// model.go — delivery (shipping) option domain model and request types.
package delivery

import (
	"encoding/json"
	"time"

	"github.com/google/uuid"
)

type DeliveryOption struct {
	ID            uuid.UUID `json:"id"`
	Code          string    `json:"code"`
	Label         string    `json:"label"`
	PriceCents    int64     `json:"price_cents"`
	FreeOverCents *int64    `json:"free_over_cents"` // subtotal at which it's free; nil = never
	EtaLabel      string    `json:"eta_label"`
	SortOrder     int       `json:"sort_order"`
	Active        bool      `json:"active"`
	CreatedAt     time.Time `json:"created_at"`
	UpdatedAt     time.Time `json:"updated_at"`
}

type CreateRequest struct {
	Code          string `json:"code" validate:"required,min=1,max=40"`
	Label         string `json:"label" validate:"required,min=1,max=100"`
	PriceCents    int64  `json:"price_cents" validate:"gte=0"`
	FreeOverCents *int64 `json:"free_over_cents" validate:"omitempty,gt=0"`
	EtaLabel      string `json:"eta_label" validate:"max=100"`
	SortOrder     int    `json:"sort_order"`
	Active        *bool  `json:"active,omitempty"`
}

type UpdateRequest struct {
	Label         string        `json:"label" validate:"required,min=1,max=100"`
	PriceCents    int64         `json:"price_cents" validate:"gte=0"`
	FreeOverCents OptionalCents `json:"free_over_cents"`
	EtaLabel      string        `json:"eta_label" validate:"max=100"`
	SortOrder     int           `json:"sort_order"`
	Active        *bool         `json:"active,omitempty"`
}

// OptionalCents tells `"free_over_cents": null` (never free) apart from a body
// that leaves the field out. A plain *int64 decodes both to nil, so a client
// that doesn't know the field would silently turn free shipping off.
type OptionalCents struct {
	Set   bool
	Value *int64
}

func (o *OptionalCents) UnmarshalJSON(b []byte) error {
	o.Set = true
	if string(b) == "null" {
		o.Value = nil
		return nil
	}
	var v int64
	if err := json.Unmarshal(b, &v); err != nil {
		return err
	}
	o.Value = &v
	return nil
}
