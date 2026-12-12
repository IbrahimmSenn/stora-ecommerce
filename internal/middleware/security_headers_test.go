package middleware

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func cspDirectives(t *testing.T, hsts bool) (map[string]string, http.Header) {
	t.Helper()
	h := SecurityHeaders(hsts)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))

	directives := map[string]string{}
	for _, d := range strings.Split(rec.Header().Get("Content-Security-Policy"), ";") {
		name, value, _ := strings.Cut(strings.TrimSpace(d), " ")
		if name != "" {
			directives[name] = value
		}
	}
	return directives, rec.Header()
}

// Registration (reCAPTCHA) and checkout (Stripe Elements) only run with real
// keys, so a missing source here passes locally and breaks only in production.
func TestSecurityHeaders_CSPAllowsThirdPartyScripts(t *testing.T) {
	d, _ := cspDirectives(t, false)

	for _, src := range []string{"https://js.stripe.com", "https://www.google.com/recaptcha/", "https://www.gstatic.com/recaptcha/"} {
		assert.Contains(t, d["script-src"], src)
	}
	for _, src := range []string{"https://js.stripe.com", "https://hooks.stripe.com", "https://www.google.com/recaptcha/", "https://recaptcha.google.com/recaptcha/"} {
		assert.Contains(t, d["frame-src"], src)
	}
	for _, src := range []string{"https://api.stripe.com", "https://www.google.com/recaptcha/"} {
		assert.Contains(t, d["connect-src"], src)
	}
	assert.Equal(t, "'none'", d["frame-ancestors"])
}

func TestSecurityHeaders_HSTSOnlyWhenEnabled(t *testing.T) {
	_, off := cspDirectives(t, false)
	assert.Empty(t, off.Get("Strict-Transport-Security"))

	_, on := cspDirectives(t, true)
	assert.Equal(t, "max-age=31536000; includeSubDomains", on.Get("Strict-Transport-Security"))
	assert.Equal(t, "DENY", on.Get("X-Frame-Options"))
	assert.Equal(t, "nosniff", on.Get("X-Content-Type-Options"))
}
