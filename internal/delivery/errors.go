// errors.go — sentinel errors for the delivery package.
package delivery

import "errors"

var (
	ErrNotFound    = errors.New("delivery option not found")
	ErrCodeExists  = errors.New("delivery option code already exists")
	ErrInvalidCode = errors.New("code must be lowercase letters, digits, and hyphens")

	ErrInvalidFreeOver = errors.New("free_over_cents must be greater than 0, or null if this option is never free")
	ErrFreeOverMissing = errors.New("free_over_cents is required: send the subtotal in cents at which this option becomes free, or null if it never does")
)
