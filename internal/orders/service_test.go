package orders

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/IbrahimmSenn/stora-ecommerce/internal/cart"
	"github.com/IbrahimmSenn/stora-ecommerce/internal/crypto"
)

const testHexKey = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

func newTestService(t *testing.T, repo *stubRepo, carts cart.Service) Service {
	return newTestServiceWithDeps(t, repo, carts, nil, nil)
}

func newTestServiceWithRefunder(t *testing.T, repo *stubRepo, carts cart.Service, refunder Refunder) Service {
	return newTestServiceWithDeps(t, repo, carts, refunder, nil)
}

func newTestServiceWithGeocoder(t *testing.T, repo *stubRepo, carts cart.Service, geocoder Geocoder) Service {
	return newTestServiceWithDeps(t, repo, carts, nil, geocoder)
}

func newTestServiceWithDeps(t *testing.T, repo *stubRepo, carts cart.Service, refunder Refunder, geocoder Geocoder) Service {
	return newTestServiceFull(t, repo, carts, refunder, geocoder, nil, nil)
}

func newTestServiceFull(t *testing.T, repo *stubRepo, carts cart.Service, refunder Refunder, geocoder Geocoder, reconciler Reconciler, canceller IntentCanceller) Service {
	t.Helper()
	enc, err := crypto.NewEncryptor(testHexKey)
	require.NoError(t, err)
	if geocoder == nil {
		geocoder = PassthroughGeocoder{}
	}
	// nil rater → falls back to the built-in flat shipping rates.
	return NewService(repo, carts, enc, geocoder, refunder, reconciler, canceller, nil)
}

type stubRefunder struct {
	calls []uuid.UUID
	err   error
}

func (s *stubRefunder) RefundOrder(_ context.Context, orderID uuid.UUID) error {
	s.calls = append(s.calls, orderID)
	return s.err
}

type stubCanceller struct {
	calls []uuid.UUID
	err   error
}

func (s *stubCanceller) CancelOrderIntents(_ context.Context, orderID uuid.UUID) error {
	s.calls = append(s.calls, orderID)
	return s.err
}

type stubReconciler struct {
	calls []uuid.UUID
	err   error
}

func (s *stubReconciler) Reconcile(_ context.Context, orderID uuid.UUID) error {
	s.calls = append(s.calls, orderID)
	return s.err
}

type stubGeocoder struct {
	err   error
	calls int
}

func (s *stubGeocoder) VerifyAddress(_ context.Context, _ CheckoutAddressRequest) error {
	s.calls++
	return s.err
}

func validRequest() CheckoutRequest {
	return CheckoutRequest{
		Email:          "buyer@example.com",
		Phone:          "5551234567",
		ShippingMethod: ShippingStandard,
		Address: CheckoutAddressRequest{
			RecipientName: "Buyer",
			Line1:         "1 Demo St",
			City:          "Townsville",
			Region:        "TS",
			PostalCode:    "00000",
			Country:       "US",
		},
	}
}

func TestCheckout_EmptyCart(t *testing.T) {
	repo := newStubRepo()
	carts := &stubCart{cartID: uuid.New(), items: nil}
	svc := newTestService(t, repo, carts)

	uid := uuid.New()
	_, err := svc.Checkout(context.Background(), &uid, nil, validRequest())
	assert.ErrorIs(t, err, ErrCartEmpty)
	assert.Empty(t, repo.orders, "no order should be inserted when cart is empty")
}

func TestCheckout_NoOwner(t *testing.T) {
	repo := newStubRepo()
	carts := &stubCart{cartID: uuid.New()}
	svc := newTestService(t, repo, carts)

	_, err := svc.Checkout(context.Background(), nil, nil, validRequest())
	assert.ErrorIs(t, err, ErrNoOwner)
}

func TestCheckout_InvalidShippingMethod(t *testing.T) {
	repo := newStubRepo()
	carts := &stubCart{cartID: uuid.New()}
	svc := newTestService(t, repo, carts)

	req := validRequest()
	req.ShippingMethod = "drone" // not in oneof=standard express
	uid := uuid.New()
	_, err := svc.Checkout(context.Background(), &uid, nil, req)
	require.Error(t, err)
	// validator rejects before we reach the rate-map check
	assert.NotErrorIs(t, err, ErrCartEmpty)
}

func TestCheckout_StockChangedDropsBelowCart(t *testing.T) {
	productID := uuid.New()
	repo := newStubRepo()
	repo.products[productID] = LockedProduct{ID: productID, Name: "Widget", Price: 1000, Stock: 1} // stock dropped

	carts := &stubCart{
		cartID: uuid.New(),
		items: []cart.CartItemDetail{{
			ID: uuid.New(), ProductID: productID, ProductPrice: 1000, Quantity: 3, Stock: 5,
		}},
	}
	svc := newTestService(t, repo, carts)

	uid := uuid.New()
	_, err := svc.Checkout(context.Background(), &uid, nil, validRequest())
	assert.ErrorIs(t, err, ErrStockChanged)
	assert.Empty(t, repo.orders, "tx must roll back on stock conflict")
}

func TestCheckout_PriceChangedTriggersConflict(t *testing.T) {
	productID := uuid.New()
	repo := newStubRepo()
	repo.products[productID] = LockedProduct{ID: productID, Name: "Widget", Price: 999, Stock: 5} // price changed

	carts := &stubCart{
		cartID: uuid.New(),
		items: []cart.CartItemDetail{{
			ID: uuid.New(), ProductID: productID, ProductPrice: 1000, Quantity: 1, Stock: 5,
		}},
	}
	svc := newTestService(t, repo, carts)

	uid := uuid.New()
	_, err := svc.Checkout(context.Background(), &uid, nil, validRequest())
	assert.ErrorIs(t, err, ErrStockChanged)
}

func TestShippingCost(t *testing.T) {
	standard := shippingRate{priceCents: 500, freeOverCents: 5000}
	express := shippingRate{priceCents: 1500}
	cases := []struct {
		name     string
		rate     shippingRate
		subtotal int64
		want     int64
	}{
		{"one cent under the threshold pays", standard, 4999, 500},
		{"exactly the threshold is free", standard, 5000, 0},
		{"over the threshold is free", standard, 12000, 0},
		{"no threshold always pays", express, 100000, 1500},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			assert.Equal(t, c.want, shippingCost(c.rate, c.subtotal))
		})
	}
}

// cartOf builds a one-line cart and a repo that has the product locked at the
// same price, so checkout succeeds with subtotal = price * qty.
func cartOf(price int64, qty int) (*stubRepo, *stubCart) {
	productID := uuid.New()
	repo := newStubRepo()
	repo.products[productID] = LockedProduct{ID: productID, Name: "Widget", Price: price, Stock: qty + 5}
	carts := &stubCart{
		cartID: uuid.New(),
		items: []cart.CartItemDetail{{
			ID: uuid.New(), ProductID: productID, ProductPrice: price, Quantity: qty, Stock: qty + 5,
		}},
	}
	return repo, carts
}

func TestCheckout_FreeStandardShippingFromThreshold(t *testing.T) {
	for _, c := range []struct {
		method       string
		price        int64
		wantShipping int64
	}{
		{ShippingStandard, 2499, 500}, // 4998
		{ShippingStandard, 2500, 0},   // 5000
		{ShippingExpress, 2500, 1500}, // express has no threshold
	} {
		repo, carts := cartOf(c.price, 2)
		req := validRequest()
		req.ShippingMethod = c.method
		uid := uuid.New()
		resp, err := newTestService(t, repo, carts).Checkout(context.Background(), &uid, nil, req)
		require.NoError(t, err)
		assert.Equal(t, c.wantShipping, resp.Order.ShippingCents, "%s on %d", c.method, 2*c.price)
		assert.Equal(t, 2*c.price+c.wantShipping, resp.Order.TotalCents)
	}
}

type stubRater struct{ price, freeOver int64 }

func (r stubRater) Rate(context.Context, string) (int64, int64, bool, error) {
	return r.price, r.freeOver, true, nil
}

func TestCheckout_UsesRaterThreshold(t *testing.T) {
	enc, err := crypto.NewEncryptor(testHexKey)
	require.NoError(t, err)
	for _, c := range []struct {
		subtotalPrice, wantShipping int64
	}{{2999, 700}, {3000, 0}} {
		repo, carts := cartOf(c.subtotalPrice, 1)
		svc := NewService(repo, carts, enc, PassthroughGeocoder{}, nil, nil, nil, stubRater{price: 700, freeOver: 3000})
		uid := uuid.New()
		resp, err := svc.Checkout(context.Background(), &uid, nil, validRequest())
		require.NoError(t, err)
		assert.Equal(t, c.wantShipping, resp.Order.ShippingCents)
	}
}

func TestCheckout_SuccessCreatesEncryptedOrder(t *testing.T) {
	productID := uuid.New()
	repo := newStubRepo()
	repo.products[productID] = LockedProduct{ID: productID, Name: "Widget", Price: 1000, Stock: 5}

	cartID := uuid.New()
	carts := &stubCart{
		cartID: cartID,
		items: []cart.CartItemDetail{{
			ID: uuid.New(), ProductID: productID, ProductPrice: 1000, Quantity: 2, Stock: 5,
		}},
	}
	svc := newTestService(t, repo, carts)

	uid := uuid.New()
	resp, err := svc.Checkout(context.Background(), &uid, nil, validRequest())
	require.NoError(t, err)

	// Subtotal = 2 * 1000; standard shipping = 500; total = 2500.
	assert.Equal(t, int64(2000), resp.Order.SubtotalCents)
	assert.Equal(t, int64(500), resp.Order.ShippingCents)
	assert.Equal(t, int64(2500), resp.Order.TotalCents)
	assert.Equal(t, StatusPendingPayment, resp.Order.Status)
	assert.Equal(t, "buyer@example.com", resp.Order.Email)
	require.Len(t, resp.Items, 1)
	assert.Equal(t, 2, resp.Items[0].Quantity)
	assert.Equal(t, "Widget", resp.Items[0].ProductName)

	// Stock decremented; cart cleared.
	assert.Equal(t, 3, repo.products[productID].Stock)
	assert.True(t, repo.clearedCarts[cartID])

	// PII stored encrypted, not as plaintext bytea.
	require.Len(t, repo.orders, 1)
	stored := repo.orders[resp.Order.ID]
	assert.NotEqual(t, []byte("buyer@example.com"), stored.EmailEnc)
	assert.NotContains(t, string(stored.EmailEnc), "buyer@example.com")
}

func TestGetByID_OwnershipMismatchUser(t *testing.T) {
	repo := newStubRepo()
	owner := uuid.New()
	id := repo.seedOrder(orderRow{UserID: &owner, Status: StatusPaid})

	carts := &stubCart{}
	svc := newTestService(t, repo, carts)

	intruder := uuid.New()
	_, err := svc.GetByID(context.Background(), &intruder, nil, id)
	assert.ErrorIs(t, err, ErrForbidden)
}

func TestGetByID_GuestSeesOwnOrder(t *testing.T) {
	repo := newStubRepo()
	guest := uuid.New()
	id := repo.seedOrder(orderRow{GuestSessionID: &guest, Status: StatusPendingPayment})

	carts := &stubCart{}
	svc := newTestService(t, repo, carts)

	resp, err := svc.GetByID(context.Background(), nil, &guest, id)
	require.NoError(t, err)
	assert.Equal(t, id, resp.Order.ID)
}

func TestCancel_ShippedRejected(t *testing.T) {
	repo := newStubRepo()
	owner := uuid.New()
	id := repo.seedOrder(orderRow{UserID: &owner, Status: StatusShipped})

	carts := &stubCart{}
	svc := newTestService(t, repo, carts)

	_, err := svc.Cancel(context.Background(), &owner, nil, id)
	assert.ErrorIs(t, err, ErrNotCancellable)
}

func TestCancel_RestoresStockAndStatus(t *testing.T) {
	repo := newStubRepo()
	productID := uuid.New()
	repo.products[productID] = LockedProduct{ID: productID, Name: "Widget", Price: 1000, Stock: 4}

	owner := uuid.New()
	id := repo.seedOrder(orderRow{UserID: &owner, Status: StatusPendingPayment})
	pid := productID
	repo.itemsByOrder[id] = []OrderItem{{ID: uuid.New(), OrderID: id, ProductID: &pid, Quantity: 3}}

	carts := &stubCart{}
	svc := newTestService(t, repo, carts)

	resp, err := svc.Cancel(context.Background(), &owner, nil, id)
	require.NoError(t, err)
	assert.Equal(t, StatusCancelled, resp.Order.Status)
	assert.Equal(t, 7, repo.products[productID].Stock, "3 units should be restocked")
}

func TestCancel_PaidOrderRefundsAndMarksRefunded(t *testing.T) {
	repo := newStubRepo()
	productID := uuid.New()
	repo.products[productID] = LockedProduct{ID: productID, Name: "Widget", Price: 1000, Stock: 4}

	owner := uuid.New()
	id := repo.seedOrder(orderRow{UserID: &owner, Status: StatusPaid})
	pid := productID
	repo.itemsByOrder[id] = []OrderItem{{ID: uuid.New(), OrderID: id, ProductID: &pid, Quantity: 2}}

	refunder := &stubRefunder{}
	svc := newTestServiceWithRefunder(t, repo, &stubCart{}, refunder)

	resp, err := svc.Cancel(context.Background(), &owner, nil, id)
	require.NoError(t, err)
	assert.Equal(t, StatusRefunded, resp.Order.Status, "paid order ends up refunded, not cancelled")
	assert.Equal(t, 6, repo.products[productID].Stock, "stock restocked from 4 → 6")
	require.Len(t, refunder.calls, 1)
	assert.Equal(t, id, refunder.calls[0])
}

func TestCancel_PaidOrderWithoutRefunderErrors(t *testing.T) {
	repo := newStubRepo()
	owner := uuid.New()
	id := repo.seedOrder(orderRow{UserID: &owner, Status: StatusPaid})

	svc := newTestService(t, repo, &stubCart{}) // no refunder

	_, err := svc.Cancel(context.Background(), &owner, nil, id)
	assert.ErrorIs(t, err, ErrRefundUnavailable)
	// Status unchanged; never touched the DB beyond the initial load.
	assert.Equal(t, StatusPaid, repo.orders[id].Status)
}

func TestCancel_RefundFailureLeavesOrderPaid(t *testing.T) {
	repo := newStubRepo()
	productID := uuid.New()
	repo.products[productID] = LockedProduct{ID: productID, Name: "Widget", Price: 1000, Stock: 4}

	owner := uuid.New()
	id := repo.seedOrder(orderRow{UserID: &owner, Status: StatusPaid})
	pid := productID
	repo.itemsByOrder[id] = []OrderItem{{ID: uuid.New(), OrderID: id, ProductID: &pid, Quantity: 2}}

	refunder := &stubRefunder{err: errors.New("stripe boom")}
	svc := newTestServiceWithRefunder(t, repo, &stubCart{}, refunder)

	_, err := svc.Cancel(context.Background(), &owner, nil, id)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "stripe boom")
	// Refund failed → no restock, status stays paid.
	assert.Equal(t, StatusPaid, repo.orders[id].Status)
	assert.Equal(t, 4, repo.products[productID].Stock)
}

// MarkPaymentFailed must release the stock reservation made at checkout —
// otherwise the rubric's "payment failure → inventory unchanged" invariant
// is violated and stock leaks every time a payment declines.
func TestMarkPaymentFailed_RestoresStockAndStatus(t *testing.T) {
	repo := newStubRepo()
	productID := uuid.New()
	// Simulate post-checkout state: stock=2 means 3 were already decremented
	// from a starting 5 when the order was created.
	repo.products[productID] = LockedProduct{ID: productID, Name: "Widget", Price: 1000, Stock: 2}

	owner := uuid.New()
	id := repo.seedOrder(orderRow{UserID: &owner, Status: StatusPendingPayment})
	pid := productID
	repo.itemsByOrder[id] = []OrderItem{{ID: uuid.New(), OrderID: id, ProductID: &pid, Quantity: 3}}

	svc := newTestService(t, repo, &stubCart{})

	require.NoError(t, svc.MarkPaymentFailed(context.Background(), id))

	assert.Equal(t, StatusPaymentFailed, repo.orders[id].Status,
		"order should be flipped to payment_failed")
	assert.Equal(t, 5, repo.products[productID].Stock,
		"the 3 units decremented at checkout must be returned on failure")
}

// --- Address verification ---------------------------------------------------

func TestCheckout_AddressUnverifiedBlocksOrder(t *testing.T) {
	productID := uuid.New()
	repo := newStubRepo()
	repo.products[productID] = LockedProduct{ID: productID, Name: "Widget", Price: 1000, Stock: 5}

	carts := &stubCart{
		cartID: uuid.New(),
		items: []cart.CartItemDetail{{
			ID: uuid.New(), ProductID: productID, ProductPrice: 1000, Quantity: 1, Stock: 5,
		}},
	}
	geo := &stubGeocoder{err: ErrAddressNotVerifiable}
	svc := newTestServiceWithGeocoder(t, repo, carts, geo)

	uid := uuid.New()
	_, err := svc.Checkout(context.Background(), &uid, nil, validRequest())
	assert.ErrorIs(t, err, ErrAddressNotVerifiable)
	assert.Equal(t, 1, geo.calls)
	assert.Empty(t, repo.orders, "no order should be created when verification fails")
	assert.Equal(t, 5, repo.products[productID].Stock, "stock must not be touched")
}

func TestCheckout_AddressOverrideAllowsThrough(t *testing.T) {
	productID := uuid.New()
	repo := newStubRepo()
	repo.products[productID] = LockedProduct{ID: productID, Name: "Widget", Price: 1000, Stock: 5}

	carts := &stubCart{
		cartID: uuid.New(),
		items: []cart.CartItemDetail{{
			ID: uuid.New(), ProductID: productID, ProductPrice: 1000, Quantity: 1, Stock: 5,
		}},
	}
	geo := &stubGeocoder{err: ErrAddressNotVerifiable}
	svc := newTestServiceWithGeocoder(t, repo, carts, geo)

	req := validRequest()
	req.AddressOverride = true
	uid := uuid.New()
	resp, err := svc.Checkout(context.Background(), &uid, nil, req)
	require.NoError(t, err)
	assert.NotEqual(t, uuid.Nil, resp.Order.ID, "override should permit the order")
	assert.Equal(t, 1, geo.calls)
	assert.Equal(t, 4, repo.products[productID].Stock, "stock decrements once the order is placed")
}

func TestCheckout_VerificationUnavailableBlocksWithoutOverride(t *testing.T) {
	productID := uuid.New()
	repo := newStubRepo()
	repo.products[productID] = LockedProduct{ID: productID, Name: "Widget", Price: 1000, Stock: 5}

	carts := &stubCart{
		cartID: uuid.New(),
		items: []cart.CartItemDetail{{
			ID: uuid.New(), ProductID: productID, ProductPrice: 1000, Quantity: 1, Stock: 5,
		}},
	}
	geo := &stubGeocoder{err: ErrAddressVerificationUnavailable}
	svc := newTestServiceWithGeocoder(t, repo, carts, geo)

	uid := uuid.New()
	_, err := svc.Checkout(context.Background(), &uid, nil, validRequest())
	assert.ErrorIs(t, err, ErrAddressVerificationUnavailable)
	assert.Empty(t, repo.orders, "transient verification failure must fail-closed")
}

func TestCheckout_VerificationUnavailableWithOverridePlacesOrder(t *testing.T) {
	productID := uuid.New()
	repo := newStubRepo()
	repo.products[productID] = LockedProduct{ID: productID, Name: "Widget", Price: 1000, Stock: 5}

	carts := &stubCart{
		cartID: uuid.New(),
		items: []cart.CartItemDetail{{
			ID: uuid.New(), ProductID: productID, ProductPrice: 1000, Quantity: 1, Stock: 5,
		}},
	}
	geo := &stubGeocoder{err: ErrAddressVerificationUnavailable}
	svc := newTestServiceWithGeocoder(t, repo, carts, geo)

	req := validRequest()
	req.AddressOverride = true
	uid := uuid.New()
	resp, err := svc.Checkout(context.Background(), &uid, nil, req)
	require.NoError(t, err)
	assert.NotEqual(t, uuid.Nil, resp.Order.ID)
}

// --- Prefill ----------------------------------------------------------------

func TestGetLatestPrefill_NoOrders(t *testing.T) {
	repo := newStubRepo()
	svc := newTestService(t, repo, &stubCart{})

	got, err := svc.GetLatestPrefill(context.Background(), uuid.New())
	require.NoError(t, err)
	assert.Nil(t, got, "users with no prior orders should produce a nil prefill (mapped to 204)")
}

func TestGetLatestPrefill_NewestOrderWins(t *testing.T) {
	repo := newStubRepo()
	enc, err := crypto.NewEncryptor(testHexKey)
	require.NoError(t, err)

	owner := uuid.New()
	older := time.Now().Add(-24 * time.Hour)
	newer := time.Now().Add(-1 * time.Hour)

	seedEncryptedOrder(t, repo, enc, orderRow{UserID: &owner, CreatedAt: older}, "old@example.com", "5550000000", ShippingStandard, "Old Name", "1 Old St")
	seedEncryptedOrder(t, repo, enc, orderRow{UserID: &owner, CreatedAt: newer}, "new@example.com", "5559999999", ShippingExpress, "New Name", "9 New Ave")

	svc := newTestService(t, repo, &stubCart{})

	got, err := svc.GetLatestPrefill(context.Background(), owner)
	require.NoError(t, err)
	require.NotNil(t, got)
	assert.Equal(t, "new@example.com", got.Email)
	assert.Equal(t, "5559999999", got.Phone)
	assert.Equal(t, ShippingExpress, got.ShippingMethod)
	assert.Equal(t, "New Name", got.Address.RecipientName)
	assert.Equal(t, "9 New Ave", got.Address.Line1)
}

func TestGetLatestPrefill_OtherUserOrdersIgnored(t *testing.T) {
	repo := newStubRepo()
	enc, err := crypto.NewEncryptor(testHexKey)
	require.NoError(t, err)

	owner := uuid.New()
	other := uuid.New()
	seedEncryptedOrder(t, repo, enc, orderRow{UserID: &other, CreatedAt: time.Now()}, "other@example.com", "", ShippingStandard, "Other", "100 Other Way")

	svc := newTestService(t, repo, &stubCart{})

	got, err := svc.GetLatestPrefill(context.Background(), owner)
	require.NoError(t, err)
	assert.Nil(t, got, "another user's order must not leak into the prefill response")
}

func seedEncryptedOrder(t *testing.T, repo *stubRepo, enc *crypto.Encryptor, row orderRow, email, phone, shippingMethod, recipient, line1 string) uuid.UUID {
	t.Helper()
	emailEnc, err := enc.Encrypt(email)
	require.NoError(t, err)
	phoneEnc, err := enc.Encrypt(phone)
	require.NoError(t, err)
	recEnc, err := enc.Encrypt(recipient)
	require.NoError(t, err)
	l1Enc, err := enc.Encrypt(line1)
	require.NoError(t, err)

	row.EmailEnc = emailEnc
	row.PhoneEnc = phoneEnc
	row.ShippingMethod = shippingMethod
	id := repo.seedOrder(row)
	repo.addresses[id] = &addressRow{RecipientNameEnc: recEnc, Line1Enc: l1Enc}
	return id
}

// --- stubs ------------------------------------------------------------------

type stubRepo struct {
	products     map[uuid.UUID]LockedProduct
	orders       map[uuid.UUID]*orderRow
	itemsByOrder map[uuid.UUID][]OrderItem
	addresses    map[uuid.UUID]*addressRow
	clearedCarts map[uuid.UUID]bool
}

func newStubRepo() *stubRepo {
	return &stubRepo{
		products:     map[uuid.UUID]LockedProduct{},
		orders:       map[uuid.UUID]*orderRow{},
		itemsByOrder: map[uuid.UUID][]OrderItem{},
		addresses:    map[uuid.UUID]*addressRow{},
		clearedCarts: map[uuid.UUID]bool{},
	}
}

func (s *stubRepo) seedOrder(row orderRow) uuid.UUID {
	if row.ID == uuid.Nil {
		row.ID = uuid.New()
	}
	if row.OrderNumber == "" {
		row.OrderNumber = "ORD-TEST"
	}
	if row.CreatedAt.IsZero() {
		row.CreatedAt = time.Now()
		row.UpdatedAt = row.CreatedAt
	}
	c := row
	s.orders[c.ID] = &c
	s.addresses[c.ID] = &addressRow{} // empty ciphertexts decrypt to ""
	return c.ID
}

func (s *stubRepo) WithTx(_ context.Context, fn func(TxRepo) error) error {
	return fn(&stubTx{parent: s})
}

func (s *stubRepo) GetByID(_ context.Context, id uuid.UUID) (*orderRow, []OrderItem, *addressRow, error) {
	o, ok := s.orders[id]
	if !ok {
		return nil, nil, nil, ErrOrderNotFound
	}
	return o, s.itemsByOrder[id], s.addresses[id], nil
}

func (s *stubRepo) GetLatestUserShipping(_ context.Context, userID uuid.UUID) (*orderRow, *addressRow, error) {
	var newest *orderRow
	for _, o := range s.orders {
		if o.UserID == nil || *o.UserID != userID {
			continue
		}
		if newest == nil || o.CreatedAt.After(newest.CreatedAt) {
			newest = o
		}
	}
	if newest == nil {
		return nil, nil, ErrOrderNotFound
	}
	addr, ok := s.addresses[newest.ID]
	if !ok {
		return nil, nil, ErrOrderNotFound
	}
	return newest, addr, nil
}

func (s *stubRepo) ListByUser(_ context.Context, userID uuid.UUID, _ string, _, _ *time.Time) ([]OrderSummary, error) {
	var out []OrderSummary
	for _, o := range s.orders {
		if o.UserID != nil && *o.UserID == userID {
			out = append(out, OrderSummary{ID: o.ID, OrderNumber: o.OrderNumber, Status: o.Status, TotalCents: o.TotalCents, ItemCount: len(s.itemsByOrder[o.ID]), CreatedAt: o.CreatedAt})
		}
	}
	return out, nil
}

func (s *stubRepo) ListByGuest(_ context.Context, guestID uuid.UUID, _ string, _, _ *time.Time) ([]OrderSummary, error) {
	var out []OrderSummary
	for _, o := range s.orders {
		if o.GuestSessionID != nil && *o.GuestSessionID == guestID {
			out = append(out, OrderSummary{ID: o.ID, OrderNumber: o.OrderNumber, Status: o.Status, TotalCents: o.TotalCents, ItemCount: len(s.itemsByOrder[o.ID]), CreatedAt: o.CreatedAt})
		}
	}
	return out, nil
}

func (s *stubRepo) UpdateStatus(_ context.Context, id uuid.UUID, status string) error {
	o, ok := s.orders[id]
	if !ok {
		return ErrOrderNotFound
	}
	o.Status = status
	return nil
}

func (s *stubRepo) TransitionStatus(_ context.Context, id uuid.UUID, from, to string) (bool, error) {
	o, ok := s.orders[id]
	if !ok || o.Status != from {
		return false, nil
	}
	o.Status = to
	return true, nil
}

func (s *stubRepo) StalePendingOrders(_ context.Context, olderThan time.Time, limit int) ([]uuid.UUID, error) {
	var out []uuid.UUID
	for id, o := range s.orders {
		if o.Status == StatusPendingPayment && o.CreatedAt.Before(olderThan) {
			out = append(out, id)
			if len(out) >= limit {
				break
			}
		}
	}
	return out, nil
}

func (s *stubRepo) ListAll(_ context.Context, _ string, _, _ *time.Time, _, _ int) ([]adminOrderRow, int, error) {
	return []adminOrderRow{}, 0, nil
}

func (s *stubRepo) ItemsForRestock(_ context.Context, orderID uuid.UUID) ([]OrderItem, error) {
	out := []OrderItem{}
	for _, it := range s.itemsByOrder[orderID] {
		if it.ProductID != nil {
			out = append(out, it)
		}
	}
	return out, nil
}

type stubTx struct {
	parent *stubRepo
}

func (t *stubTx) LockProductForUpdate(_ context.Context, productID uuid.UUID) (*LockedProduct, error) {
	p, ok := t.parent.products[productID]
	if !ok {
		return nil, errors.New("stub: product not found")
	}
	c := p
	return &c, nil
}

func (t *stubTx) DecrementStock(_ context.Context, productID uuid.UUID, qty int) error {
	p := t.parent.products[productID]
	p.Stock -= qty
	t.parent.products[productID] = p
	return nil
}

func (t *stubTx) IncrementStock(_ context.Context, productID uuid.UUID, qty int) error {
	p := t.parent.products[productID]
	p.Stock += qty
	t.parent.products[productID] = p
	return nil
}

func (t *stubTx) DeleteCartItems(_ context.Context, cartID uuid.UUID) error {
	t.parent.clearedCarts[cartID] = true
	return nil
}

func (t *stubTx) CreateOrder(_ context.Context, row *orderRow) error {
	row.ID = uuid.New()
	row.OrderNumber = "ORD-STUB"
	row.CreatedAt = time.Now()
	row.UpdatedAt = row.CreatedAt
	c := *row
	t.parent.orders[row.ID] = &c
	return nil
}

func (t *stubTx) CreateOrderItem(_ context.Context, item *OrderItem) error {
	item.ID = uuid.New()
	item.CreatedAt = time.Now()
	t.parent.itemsByOrder[item.OrderID] = append(t.parent.itemsByOrder[item.OrderID], *item)
	return nil
}

func (t *stubTx) CreateShippingAddress(_ context.Context, orderID uuid.UUID, addr *addressRow) error {
	c := *addr
	t.parent.addresses[orderID] = &c
	return nil
}

func (t *stubTx) UpdateStatus(ctx context.Context, id uuid.UUID, status string) error {
	return t.parent.UpdateStatus(ctx, id, status)
}

func (t *stubTx) TransitionStatus(ctx context.Context, id uuid.UUID, from, to string) (bool, error) {
	return t.parent.TransitionStatus(ctx, id, from, to)
}

// stubCart only implements the subset of cart.Service that the orders service actually uses.
type stubCart struct {
	cartID uuid.UUID
	items  []cart.CartItemDetail
}

func (c *stubCart) GetCart(_ context.Context, _ *uuid.UUID, _ *uuid.UUID) (*cart.CartResponse, error) {
	var total int64
	for _, it := range c.items {
		total += it.ProductPrice * int64(it.Quantity)
	}
	if c.items == nil {
		c.items = []cart.CartItemDetail{}
	}
	return &cart.CartResponse{ID: c.cartID, Items: c.items, Total: total}, nil
}
func (c *stubCart) AddItem(context.Context, *uuid.UUID, *uuid.UUID, cart.AddItemRequest) (*cart.CartResponse, error) {
	return nil, nil
}
func (c *stubCart) UpdateItem(context.Context, *uuid.UUID, *uuid.UUID, cart.UpdateItemRequest) (*cart.CartResponse, error) {
	return nil, nil
}
func (c *stubCart) RemoveItem(context.Context, *uuid.UUID, *uuid.UUID, string) (*cart.CartResponse, error) {
	return nil, nil
}
func (c *stubCart) ClearCart(context.Context, *uuid.UUID, *uuid.UUID) error { return nil }
func (c *stubCart) MergeStatus(context.Context, uuid.UUID, *uuid.UUID) (*cart.MergeStatusResponse, error) {
	return nil, nil
}
func (c *stubCart) Merge(context.Context, uuid.UUID, uuid.UUID, string) (*cart.CartResponse, error) {
	return nil, nil
}

// --- Money/inventory correctness (reaper, atomic transitions) ---

func TestExpireStaleCheckouts_RestocksAndCancels(t *testing.T) {
	repo := newStubRepo()
	productID := uuid.New()
	repo.products[productID] = LockedProduct{ID: productID, Name: "Widget", Price: 1000, Stock: 4}

	guest := uuid.New()
	// Stale pending order created two hours ago.
	id := repo.seedOrder(orderRow{GuestSessionID: &guest, Status: StatusPendingPayment, CreatedAt: time.Now().Add(-2 * time.Hour)})
	pid := productID
	repo.itemsByOrder[id] = []OrderItem{{ID: uuid.New(), OrderID: id, ProductID: &pid, Quantity: 3}}

	svc := newTestService(t, repo, &stubCart{})
	n, err := svc.ExpireStaleCheckouts(context.Background(), time.Now().Add(-30*time.Minute), 100)
	require.NoError(t, err)
	assert.Equal(t, 1, n)
	assert.Equal(t, StatusCancelled, repo.orders[id].Status)
	assert.Equal(t, 7, repo.products[productID].Stock, "reserved stock released")
}

func TestExpireStaleCheckouts_VoidsIntentsBeforeRestock(t *testing.T) {
	repo := newStubRepo()
	productID := uuid.New()
	repo.products[productID] = LockedProduct{ID: productID, Name: "Widget", Price: 1000, Stock: 0}
	guest := uuid.New()
	id := repo.seedOrder(orderRow{GuestSessionID: &guest, Status: StatusPendingPayment, CreatedAt: time.Now().Add(-2 * time.Hour)})
	pid := productID
	repo.itemsByOrder[id] = []OrderItem{{ID: uuid.New(), OrderID: id, ProductID: &pid, Quantity: 2}}

	canceller := &stubCanceller{}
	svc := newTestServiceFull(t, repo, &stubCart{}, nil, nil, nil, canceller)
	n, err := svc.ExpireStaleCheckouts(context.Background(), time.Now().Add(-30*time.Minute), 100)
	require.NoError(t, err)
	assert.Equal(t, 1, n)
	assert.Equal(t, []uuid.UUID{id}, canceller.calls, "the order's Stripe intents must be voided before its stock is released")
	assert.Equal(t, StatusCancelled, repo.orders[id].Status)
	assert.Equal(t, 2, repo.products[productID].Stock)
}

func TestExpireStaleCheckouts_PaymentInFlightReconcilesInsteadOfReaping(t *testing.T) {
	repo := newStubRepo()
	guest := uuid.New()
	id := repo.seedOrder(orderRow{GuestSessionID: &guest, Status: StatusPendingPayment, CreatedAt: time.Now().Add(-2 * time.Hour)})

	canceller := &stubCanceller{err: fmt.Errorf("intent pi_x is succeeded: %w", ErrPaymentInFlight)}
	reconciler := &stubReconciler{}
	svc := newTestServiceFull(t, repo, &stubCart{}, nil, nil, reconciler, canceller)
	n, err := svc.ExpireStaleCheckouts(context.Background(), time.Now().Add(-30*time.Minute), 100)
	require.NoError(t, err)
	assert.Equal(t, 0, n)
	assert.Equal(t, StatusPendingPayment, repo.orders[id].Status, "an order with a live payment must not be cancelled")
	assert.Equal(t, []uuid.UUID{id}, reconciler.calls, "the stuck payment should be reconciled")
}

func TestExpireStaleCheckouts_CancellerErrorSkipsOrder(t *testing.T) {
	repo := newStubRepo()
	productID := uuid.New()
	repo.products[productID] = LockedProduct{ID: productID, Name: "Widget", Price: 1000, Stock: 0}
	guest := uuid.New()
	id := repo.seedOrder(orderRow{GuestSessionID: &guest, Status: StatusPendingPayment, CreatedAt: time.Now().Add(-2 * time.Hour)})
	pid := productID
	repo.itemsByOrder[id] = []OrderItem{{ID: uuid.New(), OrderID: id, ProductID: &pid, Quantity: 2}}

	canceller := &stubCanceller{err: errors.New("stripe is down")}
	svc := newTestServiceFull(t, repo, &stubCart{}, nil, nil, nil, canceller)
	n, err := svc.ExpireStaleCheckouts(context.Background(), time.Now().Add(-30*time.Minute), 100)
	require.NoError(t, err)
	assert.Equal(t, 0, n)
	assert.Equal(t, StatusPendingPayment, repo.orders[id].Status, "if the intent can't be voided the stock must stay reserved")
	assert.Equal(t, 0, repo.products[productID].Stock)
}

func TestExpireStaleCheckouts_SkipsFreshAndNonPending(t *testing.T) {
	repo := newStubRepo()
	guest := uuid.New()
	fresh := repo.seedOrder(orderRow{GuestSessionID: &guest, Status: StatusPendingPayment, CreatedAt: time.Now()})
	paid := repo.seedOrder(orderRow{GuestSessionID: &guest, Status: StatusPaid, CreatedAt: time.Now().Add(-2 * time.Hour)})

	svc := newTestService(t, repo, &stubCart{})
	n, err := svc.ExpireStaleCheckouts(context.Background(), time.Now().Add(-30*time.Minute), 100)
	require.NoError(t, err)
	assert.Equal(t, 0, n)
	assert.Equal(t, StatusPendingPayment, repo.orders[fresh].Status)
	assert.Equal(t, StatusPaid, repo.orders[paid].Status)
}

func TestAdminUpdateStatus_CancelPostPaymentBlocked(t *testing.T) {
	repo := newStubRepo()
	id := repo.seedOrder(orderRow{Status: StatusShipped})
	svc := newTestService(t, repo, &stubCart{})

	_, err := svc.AdminUpdateStatus(context.Background(), id, StatusCancelled)
	assert.ErrorIs(t, err, ErrNotCancellable, "a shipped (post-payment) order can't be cancelled without a refund")
	assert.Equal(t, StatusShipped, repo.orders[id].Status)
}

func TestAdminUpdateStatus_CancelPendingRestocks(t *testing.T) {
	repo := newStubRepo()
	productID := uuid.New()
	repo.products[productID] = LockedProduct{ID: productID, Name: "Widget", Price: 1000, Stock: 2}
	id := repo.seedOrder(orderRow{Status: StatusPendingPayment})
	pid := productID
	repo.itemsByOrder[id] = []OrderItem{{ID: uuid.New(), OrderID: id, ProductID: &pid, Quantity: 5}}
	svc := newTestService(t, repo, &stubCart{})

	_, err := svc.AdminUpdateStatus(context.Background(), id, StatusCancelled)
	require.NoError(t, err)
	assert.Equal(t, StatusCancelled, repo.orders[id].Status)
	assert.Equal(t, 7, repo.products[productID].Stock, "unpaid cancel releases reserved stock")
}

func TestMarkPaid_Idempotent(t *testing.T) {
	repo := newStubRepo()
	id := repo.seedOrder(orderRow{Status: StatusPendingPayment})
	svc := newTestService(t, repo, &stubCart{})

	paid, err := svc.MarkPaid(context.Background(), id)
	require.NoError(t, err)
	assert.True(t, paid)
	assert.Equal(t, StatusPaid, repo.orders[id].Status)
	// Second call is a no-op that still reports paid (webhook replay).
	paid, err = svc.MarkPaid(context.Background(), id)
	require.NoError(t, err)
	assert.True(t, paid)
	assert.Equal(t, StatusPaid, repo.orders[id].Status)
}

func TestMarkPaid_CancelledOrderReportsNotPaid(t *testing.T) {
	repo := newStubRepo()
	// Reaped/cancelled before the (late) payment landed.
	id := repo.seedOrder(orderRow{Status: StatusCancelled})
	svc := newTestService(t, repo, &stubCart{})

	paid, err := svc.MarkPaid(context.Background(), id)
	require.NoError(t, err)
	assert.False(t, paid, "a charge on a cancelled order must not be reported as paid")
	assert.Equal(t, StatusCancelled, repo.orders[id].Status, "the cancelled status must not be overwritten")
}

func TestCancel_SecondCancelDoesNotDoubleRestock(t *testing.T) {
	repo := newStubRepo()
	productID := uuid.New()
	repo.products[productID] = LockedProduct{ID: productID, Name: "Widget", Price: 1000, Stock: 0}
	owner := uuid.New()
	id := repo.seedOrder(orderRow{UserID: &owner, Status: StatusPendingPayment})
	pid := productID
	repo.itemsByOrder[id] = []OrderItem{{ID: uuid.New(), OrderID: id, ProductID: &pid, Quantity: 3}}
	svc := newTestService(t, repo, &stubCart{})

	_, err := svc.Cancel(context.Background(), &owner, nil, id)
	require.NoError(t, err)
	assert.Equal(t, 3, repo.products[productID].Stock)

	// A second cancel of the now-cancelled order must not restock again.
	_, err = svc.Cancel(context.Background(), &owner, nil, id)
	assert.ErrorIs(t, err, ErrNotCancellable)
	assert.Equal(t, 3, repo.products[productID].Stock, "stock unchanged on repeat cancel")
}
