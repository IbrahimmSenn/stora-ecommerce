package delivery

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

type stubRepo struct {
	created   *DeliveryOption
	createErr error
	rateCents int64
	freeOver  int64
	rateOK    bool
}

func (s *stubRepo) List(context.Context, bool) ([]DeliveryOption, error) { return nil, nil }
func (s *stubRepo) Create(_ context.Context, o DeliveryOption) (*DeliveryOption, error) {
	if s.createErr != nil {
		return nil, s.createErr
	}
	s.created = &o
	return &o, nil
}
func (s *stubRepo) Update(_ context.Context, _ string, o DeliveryOption) (*DeliveryOption, error) {
	return &o, nil
}
func (s *stubRepo) Delete(context.Context, string) error { return nil }
func (s *stubRepo) RateByCode(context.Context, string) (int64, int64, bool, error) {
	return s.rateCents, s.freeOver, s.rateOK, nil
}

func boolPtr(b bool) *bool    { return &b }
func int64Ptr(n int64) *int64 { return &n }

func TestCreate_NormalizesCodeAndDefaultsActive(t *testing.T) {
	repo := &stubRepo{}
	s := NewService(repo)
	got, err := s.Create(context.Background(), CreateRequest{Code: "  NEXT-Day ", Label: "Next day", PriceCents: 2000})
	assert.NoError(t, err)
	assert.Equal(t, "next-day", got.Code, "code lowercased and trimmed")
	assert.True(t, got.Active, "active defaults to true")
}

func TestCreate_RejectsBadCode(t *testing.T) {
	s := NewService(&stubRepo{})
	_, err := s.Create(context.Background(), CreateRequest{Code: "next day!", Label: "X", PriceCents: 1})
	assert.ErrorIs(t, err, ErrInvalidCode)
}

func TestCreate_RejectsNegativePrice(t *testing.T) {
	s := NewService(&stubRepo{})
	_, err := s.Create(context.Background(), CreateRequest{Code: "x", Label: "X", PriceCents: -5})
	assert.Error(t, err, "negative price should fail validation")
}

func TestCreate_HonorsExplicitInactive(t *testing.T) {
	s := NewService(&stubRepo{})
	got, err := s.Create(context.Background(), CreateRequest{Code: "x", Label: "X", PriceCents: 0, Active: boolPtr(false)})
	assert.NoError(t, err)
	assert.False(t, got.Active)
}

func TestRate_DelegatesToRepo(t *testing.T) {
	s := NewService(&stubRepo{rateCents: 500, freeOver: 5000, rateOK: true})
	cents, freeOver, ok, err := s.Rate(context.Background(), "standard")
	assert.NoError(t, err)
	assert.True(t, ok)
	assert.Equal(t, int64(500), cents)
	assert.Equal(t, int64(5000), freeOver)
}

func TestCreate_FreeShippingThreshold(t *testing.T) {
	repo := &stubRepo{}
	s := NewService(repo)

	_, err := s.Create(context.Background(), CreateRequest{Code: "std", Label: "Standard", PriceCents: 500, FreeOverCents: int64Ptr(5000)})
	assert.NoError(t, err)
	if assert.NotNil(t, repo.created.FreeOverCents) {
		assert.Equal(t, int64(5000), *repo.created.FreeOverCents)
	}

	_, err = s.Create(context.Background(), CreateRequest{Code: "exp", Label: "Express", PriceCents: 1500})
	assert.NoError(t, err)
	assert.Nil(t, repo.created.FreeOverCents, "omitted threshold means never free")

	for _, bad := range []int64{0, -100} {
		_, err = s.Create(context.Background(), CreateRequest{Code: "x", Label: "X", PriceCents: 500, FreeOverCents: int64Ptr(bad)})
		assert.Error(t, err, "threshold %d must be rejected", bad)
	}
}

func TestUpdate_FreeShippingThreshold(t *testing.T) {
	s := NewService(&stubRepo{})
	update := func(free OptionalCents) (*DeliveryOption, error) {
		return s.Update(context.Background(), "id", UpdateRequest{Label: "Standard", PriceCents: 500, FreeOverCents: free})
	}

	got, err := update(OptionalCents{Set: true, Value: int64Ptr(5000)})
	if assert.NoError(t, err) && assert.NotNil(t, got.FreeOverCents) {
		assert.Equal(t, int64(5000), *got.FreeOverCents)
	}

	got, err = update(OptionalCents{Set: true})
	assert.NoError(t, err)
	assert.Nil(t, got.FreeOverCents, "explicit null means never free")

	_, err = update(OptionalCents{})
	assert.ErrorIs(t, err, ErrFreeOverMissing, "an omitted threshold must not clear the stored one")

	for _, bad := range []int64{0, -100} {
		_, err = update(OptionalCents{Set: true, Value: int64Ptr(bad)})
		assert.ErrorIs(t, err, ErrInvalidFreeOver, "threshold %d", bad)
	}
}

func TestUpdateRequest_DecodesThresholdPresence(t *testing.T) {
	cases := []struct {
		body  string
		set   bool
		value *int64
	}{
		{`{"label":"S","price_cents":500}`, false, nil},
		{`{"label":"S","price_cents":500,"free_over_cents":null}`, true, nil},
		{`{"label":"S","price_cents":500,"free_over_cents":5000}`, true, int64Ptr(5000)},
	}
	for _, c := range cases {
		var req UpdateRequest
		if assert.NoError(t, json.Unmarshal([]byte(c.body), &req), c.body) {
			assert.Equal(t, c.set, req.FreeOverCents.Set, c.body)
			assert.Equal(t, c.value, req.FreeOverCents.Value, c.body)
		}
	}

	var req UpdateRequest
	assert.Error(t, json.Unmarshal([]byte(`{"free_over_cents":"50"}`), &req), "a string threshold is a bad request")
}

func TestHandler_ValidationErrorsNameTheField(t *testing.T) {
	h := NewHandler(NewService(&stubRepo{}))
	cases := []struct {
		method, body, want string
	}{
		{http.MethodPost, `{"code":"std","label":"Standard","price_cents":500,"free_over_cents":0}`, "free_over_cents must be greater than 0"},
		{http.MethodPost, `{"code":"std","label":"","price_cents":500}`, "label is required"},
		{http.MethodPost, `{"code":"std","label":"Standard","price_cents":-1}`, "price_cents must be 0 or more"},
		{http.MethodPut, `{"label":"Standard","price_cents":500,"free_over_cents":0}`, "free_over_cents must be greater than 0"},
		{http.MethodPut, `{"label":"Standard","price_cents":600}`, "free_over_cents is required"},
	}
	for _, c := range cases {
		req := httptest.NewRequest(c.method, "/api/v1/admin/delivery-options/x", strings.NewReader(c.body))
		rec := httptest.NewRecorder()
		if c.method == http.MethodPost {
			h.Create(rec, req)
		} else {
			h.Update(rec, req)
		}
		assert.Equal(t, http.StatusBadRequest, rec.Code, c.body)
		assert.Contains(t, rec.Body.String(), c.want, c.body)
	}
}
