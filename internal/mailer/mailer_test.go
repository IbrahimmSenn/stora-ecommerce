package mailer

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func headers(msg string) []string {
	head, _, _ := strings.Cut(msg, "\r\n\r\n")
	return strings.Split(head, "\r\n")
}

func TestBuildMessage_PlainSubjectUnchanged(t *testing.T) {
	msg := buildMessage("shop@stora.test", "jane@example.com", "Order confirmed", "<p>hi</p>")
	assert.Contains(t, headers(msg), "Subject: Order confirmed")
	assert.True(t, strings.HasSuffix(msg, "\r\n\r\n<p>hi</p>"))
}

func TestBuildMessage_SubjectCannotInjectHeaders(t *testing.T) {
	msg := buildMessage("shop@stora.test", "support@stora.test",
		"Contact form: hi\r\nBcc: everyone@example.com\r\nContent-Type: text/plain", "<p>x</p>")
	for _, h := range headers(msg) {
		assert.False(t, strings.HasPrefix(h, "Bcc:"), "injected header %q", h)
		assert.NotEqual(t, "Content-Type: text/plain", h)
	}
	assert.Equal(t, 1, strings.Count(msg, "Content-Type:"))
}

func TestBuildMessage_EncodesNonASCIISubject(t *testing.T) {
	msg := buildMessage("shop@stora.test", "jane@example.com", "Tilaus vahvistettu — kiitos", "")
	assert.Contains(t, msg, "Subject: =?utf-8?q?")
	assert.NotContains(t, msg, "—", "raw UTF-8 is not allowed in a header")
}
