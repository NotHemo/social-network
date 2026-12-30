package services

import "strings"

// likeContains is the LIKE pattern for "contains this text", with LIKE's own
// wildcard characters in the text escaped, so a search for "100%" does not
// match every row. Use it with ESCAPE '\'.
func likeContains(text string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return "%" + r.Replace(text) + "%"
}
