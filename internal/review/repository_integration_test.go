//go:build integration

// These tests run ListByProduct against real Postgres. The service-level tests
// use a stub repository, so they never execute this SQL and cannot catch
// scan-type or NULL-handling faults — which is exactly how the guest-viewer
// regression below reached production. They run only under `-tags=integration`
// against TEST_DATABASE_URL (a migrated schema).
package review

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/IbrahimmSenn/stora-ecommerce/internal/testdb"
)

func seedReview(t *testing.T, pool *pgxpool.Pool) (productID, userID, reviewID uuid.UUID) {
	t.Helper()
	ctx := context.Background()

	productID = uuid.New()
	_, err := pool.Exec(ctx,
		`INSERT INTO products (id, name, price, stock_quantity, weight_g) VALUES ($1,$2,$3,$4,$5)`,
		productID, "itest-review-product", 1000, 5, 100)
	require.NoError(t, err)
	t.Cleanup(func() { _, _ = pool.Exec(ctx, `DELETE FROM products WHERE id = $1`, productID) })

	userID = uuid.New()
	_, err = pool.Exec(ctx,
		`INSERT INTO users (id, password_hash, email_hmac) VALUES ($1,$2,$3)`,
		userID, "x", []byte("itest-"+userID.String()))
	require.NoError(t, err)
	t.Cleanup(func() { _, _ = pool.Exec(ctx, `DELETE FROM users WHERE id = $1`, userID) })

	reviewID = uuid.New()
	_, err = pool.Exec(ctx,
		`INSERT INTO reviews (id, user_id, product_id, rating, comment, status)
		 VALUES ($1,$2,$3,$4,$5,$6)`,
		reviewID, userID, productID, 4, "itest review", StatusApproved)
	require.NoError(t, err)

	return productID, userID, reviewID
}

// TestIntegration_ListByProduct_GuestViewer: an anonymous shopper has no viewer
// ID, so $4 goes to Postgres as NULL. `rv.user_id = NULL` is NULL rather than
// false, and NULL will not scan into PublicReview.MineToEdit (a plain bool) —
// which returned a 500 on every product detail page for logged-out visitors.
// COALESCE keeps the column false instead.
func TestIntegration_ListByProduct_GuestViewer(t *testing.T) {
	pool := testdb.Pool(t)
	repo := NewRepository(pool)
	productID, _, _ := seedReview(t, pool)

	for _, sort := range []string{SortHelpful, SortNewest, SortHighest, SortLowest} {
		t.Run(sort, func(t *testing.T) {
			res, err := repo.ListByProduct(context.Background(), ListParams{
				ProductID: productID.String(),
				Sort:      sort,
				Page:      1,
				PageSize:  10,
				ViewerID:  nil, // guest
			})
			require.NoError(t, err)
			require.Len(t, res.Reviews, 1)
			assert.False(t, res.Reviews[0].MineToEdit, "guest owns no review")
			assert.False(t, res.Reviews[0].VotedByMe, "guest has cast no vote")
		})
	}
}

// TestIntegration_ListByProduct_AuthorViewer: the same query with a real viewer
// still reports ownership and voting correctly, so the COALESCE above did not
// flatten the authenticated case to false.
func TestIntegration_ListByProduct_AuthorViewer(t *testing.T) {
	pool := testdb.Pool(t)
	repo := NewRepository(pool)
	productID, userID, reviewID := seedReview(t, pool)

	_, err := pool.Exec(context.Background(),
		`INSERT INTO review_votes (review_id, user_id) VALUES ($1,$2)`, reviewID, userID)
	require.NoError(t, err)

	res, err := repo.ListByProduct(context.Background(), ListParams{
		ProductID: productID.String(),
		Page:      1,
		PageSize:  10,
		ViewerID:  &userID,
	})
	require.NoError(t, err)
	require.Len(t, res.Reviews, 1)
	assert.True(t, res.Reviews[0].MineToEdit, "author should be able to edit own review")
	assert.True(t, res.Reviews[0].VotedByMe)
	assert.Equal(t, 1, res.Reviews[0].HelpfulCount)

	// A different signed-in viewer owns nothing and has voted for nothing.
	other := uuid.New()
	res, err = repo.ListByProduct(context.Background(), ListParams{
		ProductID: productID.String(),
		Page:      1,
		PageSize:  10,
		ViewerID:  &other,
	})
	require.NoError(t, err)
	require.Len(t, res.Reviews, 1)
	assert.False(t, res.Reviews[0].MineToEdit)
	assert.False(t, res.Reviews[0].VotedByMe)
}
