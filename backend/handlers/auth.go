package handlers

import (
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode"

	"github.com/mattn/go-sqlite3"
	"golang.org/x/crypto/bcrypt"

	"social-network/backend/httpx"
	"social-network/backend/middleware"
	"social-network/backend/models"
	"social-network/backend/services"
)

// Registration limits. The name and optional-field caps match what
// UpdateProfile already enforces, so anything that registers can also be
// saved again later from the profile page.
const (
	maxEmailLen    = 50 // the register form's EMAIL_MAX
	maxNameLen     = 50
	maxNicknameLen = 50
	maxAboutMeLen  = 1000

	minPasswordLen = 8
	// bcrypt hashes the first 72 bytes and silently drops the rest, so that
	// is the real ceiling -- past it two different passwords become the same
	// password. Counted in bytes rather than characters because bytes are
	// what bcrypt truncates: an emoji costs four of them.
	maxPasswordBytes = 72

	dateLayout = "2006-01-02"

	// The register form shows this exact sentence for the same failures.
	dateOfBirthError = "Date of birth must be a valid past date in YYYY-MM-DD format."

	// Birthdays before this are refused as implausible. The register form
	// uses the same floor.
	minBirthYear = 1900

	// Registration is 18+, so a birthday less than this many years ago is
	// rejected rather than silently accepted.
	minAgeYears = 18
)

// AuthHandlers groups the register/login/logout/me endpoints. Constructed
// once in server.go and wired to routes.
type AuthHandlers struct {
	Users        *services.UserService
	Sessions     *services.SessionService
	CookieName   string
	CookieSecure bool

	// Guards the public nickname lookup; nil disables the limit.
	NicknameLimiter *rateLimiter

	// Guards login. Without it one address can be tried against as fast as
	// bcrypt will answer, indefinitely. nil disables the limit.
	LoginLimiter *rateLimiter
}

// decoyHash is a throwaway bcrypt hash built once at startup at the same cost
// real passwords use. Login compares against it when no account matched, so a
// miss costs what a hit costs; see the comment at that call.
var decoyHash = func() []byte {
	h, err := bcrypt.GenerateFromPassword([]byte("not a real password"), bcrypt.DefaultCost)
	if err != nil {
		// Only reachable if bcrypt itself is broken. A nil hash still makes
		// the comparison fail, it just stops costing time.
		return nil
	}
	return h
}()

type registerRequest struct {
	Email       string  `json:"email"`
	Password    string  `json:"password"`
	FirstName   string  `json:"first_name"`
	LastName    string  `json:"last_name"`
	DateOfBirth string  `json:"date_of_birth"`
	Nickname    *string `json:"nickname"`
	AboutMe     *string `json:"about_me"`
	AvatarPath  *string `json:"avatar_path"`
}

func (h *AuthHandlers) Register(w http.ResponseWriter, r *http.Request) {
	var req registerRequest
	if !decodeJSON(w, r, &req) {
		return
	}

	email, problem := emailProblem(req.Email)
	if problem != "" {
		httpx.WriteError(w, models.ErrValidation, problem)
		return
	}
	if problem := passwordProblem(req.Password); problem != "" {
		httpx.WriteError(w, models.ErrValidation, problem)
		return
	}
	// trimmed both validates and normalizes, so the stored name is the
	// trimmed one — "  Ada  " used to pass the check and then be saved
	// with its padding intact.
	firstName, ok := validName(req.FirstName, maxNameLen, firstNameRules)
	if !ok {
		httpx.WriteError(w, models.ErrValidation,
			"first name must include a letter, cannot start with a number, and may only contain letters, numbers, spaces, hyphens and apostrophes")
		return
	}
	lastName, ok := validName(req.LastName, maxNameLen, lastNameRules)
	if !ok {
		httpx.WriteError(w, models.ErrValidation,
			"last name may only contain letters, numbers, spaces, hyphens and apostrophes")
		return
	}
	dateOfBirth, ok := validDateOfBirth(req.DateOfBirth)
	if !ok {
		httpx.WriteError(w, models.ErrValidation, dateOfBirthError)
		return
	}
	if !oldEnough(dateOfBirth) {
		httpx.WriteError(w, models.ErrValidation, "you must be at least 18 years old to register")
		return
	}
	nickname, ok := optionalText(req.Nickname, maxNicknameLen)
	if !ok {
		httpx.WriteError(w, models.ErrValidation, "nickname is too long")
		return
	}
	aboutMe, ok := optionalText(req.AboutMe, maxAboutMeLen)
	if !ok {
		httpx.WriteError(w, models.ErrValidation, "about_me is too long")
		return
	}
	if !validUploadPath(req.AvatarPath) {
		httpx.WriteError(w, models.ErrValidation, "invalid avatar_path")
		return
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	if err != nil {
		httpx.WriteError(w, models.ErrInternal, "could not process password")
		return
	}

	user, err := h.Users.Create(services.NewUser{
		Email:        email,
		PasswordHash: string(hash),
		FirstName:    firstName,
		LastName:     lastName,
		DateOfBirth:  dateOfBirth,
		Nickname:     nickname,
		AboutMe:      aboutMe,
		AvatarPath:   req.AvatarPath,
	})
	if err != nil {
		var sqliteErr sqlite3.Error
		if errors.As(err, &sqliteErr) && sqliteErr.Code == sqlite3.ErrConstraint {
			// Two unique constraints can fire here now, so say which one.
			if strings.Contains(err.Error(), "nickname") {
				httpx.WriteError(w, models.ErrConflict, "That nickname is already taken")
				return
			}
			httpx.WriteError(w, models.ErrConflict, "Email is already registered")
			return
		}
		httpx.WriteError(w, models.ErrInternal, "could not create user")
		return
	}

	if !h.startSession(w, r, user) {
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, user.ToCurrentUser())
}

// NicknameAvailable is GET /api/auth/nickname-available?nickname=X, used by
// the register form's live check. It is deliberately public — there is no
// session yet on that screen — so it is kept as narrow as possible: it
// returns a single boolean, never a user row, and is rate limited per IP.
//
// Nicknames are public display names shown on every post, so "is this one
// taken" leaks nothing that browsing the site would not. It is also only
// advisory: the unique index is what actually prevents a duplicate, since
// another signup can land between this check and the submit.
func (h *AuthHandlers) NicknameAvailable(w http.ResponseWriter, r *http.Request) {
	if h.NicknameLimiter != nil && !h.NicknameLimiter.allow(clientIP(r)) {
		httpx.WriteError(w, models.ErrRateLimited, "too many checks, please slow down")
		return
	}

	nickname := strings.TrimSpace(r.URL.Query().Get("nickname"))
	if nickname == "" || len([]rune(nickname)) > maxNicknameLen {
		httpx.WriteError(w, models.ErrValidation, "nickname is required and must be 50 characters or fewer")
		return
	}

	taken, err := h.Users.NicknameTaken(nickname)
	if err != nil {
		internal(w, "nickname availability", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]bool{"available": !taken})
}

// loginRequest carries one field that may hold an email or a nickname.
// "email" is still accepted so older clients keep working.
type loginRequest struct {
	Login    string `json:"login"`
	Email    string `json:"email"`
	Password string `json:"password"`
}

func (h *AuthHandlers) Login(w http.ResponseWriter, r *http.Request) {
	// Checked before the body is even read: a rejected attempt should cost
	// this server as little as possible.
	if h.LoginLimiter != nil && !h.LoginLimiter.allow(clientIP(r)) {
		httpx.WriteError(w, models.ErrRateLimited, "too many login attempts, please wait a minute")
		return
	}

	var req loginRequest
	if !decodeJSON(w, r, &req) {
		return
	}

	login := strings.TrimSpace(req.Login)
	if login == "" {
		login = strings.TrimSpace(req.Email)
	}
	if login == "" {
		httpx.WriteError(w, models.ErrValidation, "email or nickname is required")
		return
	}
	// No format check and no guessing from the text: the lookup tries both
	// columns, and anything that matches no account gets the same generic
	// error as a wrong password, so a failed attempt never reveals which half
	// was wrong or whether the account exists.
	user, err := h.Users.GetByEmailOrNickname(strings.ToLower(login), login)
	if err != nil {
		// Same wording as a wrong password, and now the same cost. Without
		// this compare a miss answers in about a millisecond while a real
		// account spends bcrypt's ~60ms, and that gap alone tells a caller
		// which addresses are registered -- identical error text cannot hide
		// a timing difference.
		_ = bcrypt.CompareHashAndPassword(decoyHash, []byte(req.Password))
		httpx.WriteError(w, models.ErrUnauthorized, "invalid email/nickname or password")
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(req.Password)) != nil {
		httpx.WriteError(w, models.ErrUnauthorized, "invalid email/nickname or password")
		return
	}

	if !h.startSession(w, r, user) {
		return
	}
	httpx.WriteJSON(w, http.StatusOK, user.ToCurrentUser())
}

func (h *AuthHandlers) Logout(w http.ResponseWriter, r *http.Request) {
	if cookie, err := r.Cookie(h.CookieName); err == nil {
		_ = h.Sessions.Delete(cookie.Value)
	}
	http.SetCookie(w, &http.Cookie{
		Name:     h.CookieName,
		Value:    "",
		Path:     "/",
		Expires:  time.Unix(0, 0),
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   h.CookieSecure,
		SameSite: http.SameSiteLaxMode,
	})
	w.WriteHeader(http.StatusNoContent)
}

func (h *AuthHandlers) Me(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.UserFromContext(r.Context())
	if !ok {
		httpx.WriteError(w, models.ErrUnauthorized, "authentication required")
		return
	}
	httpx.WriteJSON(w, http.StatusOK, user.ToCurrentUser())
}

// emailRE is the register form's EMAIL_RE, character for character, so the
// browser and the server accept exactly the same addresses: a dot-atom local
// part (no leading, trailing or doubled dot) and a domain of labels that do
// not start or end with a hyphen, ending in a TLD of two or more letters.
// net/mail was used before, but it also takes quoted local parts and
// single-letter TLDs the form refuses, so the two sides disagreed.
var emailRE = regexp.MustCompile(
	// Interpreted string, because the class contains a backtick.
	"^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*" +
		`@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$`)

// emailProblem normalizes an address and returns it with "" when it is
// usable, or with the reason it is not. The checks and their wording mirror
// emailProblem in the register form.
func emailProblem(raw string) (string, string) {
	trimmed := strings.TrimSpace(raw)
	switch {
	case trimmed == "":
		return "", "Email is required"
	case len(trimmed) > maxEmailLen:
		return "", "Email must be 50 characters or fewer"
	case !emailRE.MatchString(trimmed):
		return "", "Enter a valid email address, like name@example.com"
	}

	local := trimmed[:strings.LastIndex(trimmed, "@")]
	// "12345@example.com" is well formed, but the local part has to carry at
	// least one letter.
	if !strings.ContainsAny(local, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz") {
		return "", "The part before @ must contain at least one letter"
	}
	return strings.ToLower(trimmed), ""
}

// passwordProblem returns the reason a password is unusable, or "" when it
// is fine. The password itself is never trimmed — spaces are legitimate
// inside a passphrase — but one made entirely of whitespace is rejected,
// which the old length-only check accepted (eight spaces counted as eight
// characters).
func passwordProblem(pw string) string {
	runes := []rune(pw)
	switch {
	case strings.TrimSpace(pw) == "":
		return "password cannot be blank or only spaces"
	case len(runes) < minPasswordLen:
		return "password must be at least 8 characters"
	case len(pw) > maxPasswordBytes:
		return "password is too long (72 bytes maximum)"
	}

	var lower, upper, digit, symbol bool
	for _, r := range runes {
		switch {
		case unicode.IsLower(r):
			lower = true
		case unicode.IsUpper(r):
			upper = true
		case unicode.IsDigit(r):
			digit = true
		case unicode.IsSpace(r):
			// A space is neither a symbol nor a letter; it counts for nothing.
		default:
			// Everything left is punctuation or a symbol: ! @ # $ % ^ & * ( ) ...
			symbol = true
		}
	}

	var missing []string
	if !lower {
		missing = append(missing, "a lowercase letter")
	}
	if !upper {
		missing = append(missing, "an uppercase letter")
	}
	if !digit {
		missing = append(missing, "a number")
	}
	if !symbol {
		missing = append(missing, "a symbol")
	}
	if len(missing) > 0 {
		return "password must contain " + strings.Join(missing, ", ")
	}
	return ""
}

// validDateOfBirth requires the YYYY-MM-DD that the register form sends, a
// day that exists on the calendar, and a date strictly before today.
// Previously any non-empty string was stored, so "banana" was a valid
// birthday, and today's date passed as "past".
func validDateOfBirth(raw string) (string, bool) {
	value := strings.TrimSpace(raw)

	// time.Parse enforces the layout and real calendar days, so 2025-13-01
	// and 2025-02-30 are both rejected here.
	dob, err := time.Parse(dateLayout, value)
	if err != nil {
		return "", false
	}
	// It is still happy with year 1000, so bracket it to dates a living
	// person could plausibly have. time.Parse gives midnight UTC, so
	// comparing with the start of today (UTC) refuses today and later.
	today := time.Now().UTC().Truncate(24 * time.Hour)
	if !dob.Before(today) || dob.Year() < minBirthYear {
		return "", false
	}
	return value, true
}

// oldEnough is separate from validDateOfBirth so the caller can tell a
// malformed date from a real one that is simply too recent.
func oldEnough(value string) bool {
	dob, err := time.Parse(dateLayout, value)
	if err != nil {
		return false
	}
	// Calendar arithmetic, not 365-day years: someone born on 29 Feb turns
	// 18 on the date AddDate lands on, not a day or two either side.
	return !dob.AddDate(minAgeYears, 0, 0).After(time.Now().UTC())
}

// nameRules is how the two name fields differ. A first name has to read as
// a name; a surname is looser, because "3rd" and "123" are things people
// are actually registered under.
type nameRules struct {
	allowLeadingDigit bool
	requireLetter     bool
}

var (
	firstNameRules = nameRules{allowLeadingDigit: false, requireLetter: true}
	lastNameRules  = nameRules{allowLeadingDigit: true, requireLetter: false}
)

// validName accepts letters, digits, spaces, hyphens and apostrophes and
// nothing else -- punctuation such as "." "," ":" and other symbols are
// rejected. Whatever the rules, a name must carry at least one letter or
// digit, so one made only of hyphens or apostrophes is still refused.
func validName(raw string, max int, rules nameRules) (string, bool) {
	name := strings.TrimSpace(raw)
	if name == "" || len([]rune(name)) > max {
		return "", false
	}
	if !rules.allowLeadingDigit && unicode.IsDigit([]rune(name)[0]) {
		return "", false
	}
	letters, digits := 0, 0
	for _, r := range name {
		switch {
		case unicode.IsLetter(r):
			letters++
		case unicode.IsDigit(r):
			digits++
		case r == ' ', r == '-', r == '\'':
		default:
			return "", false
		}
	}
	if rules.requireLetter && letters == 0 {
		return "", false
	}
	if letters+digits == 0 {
		return "", false
	}
	return name, true
}

// startSession issues a fresh session cookie and reports whether it worked.
// The caller must stop on false: the error response is already written, and
// writing a 201 on top of it would send two statuses for one request.
//
// Any session the request already carries is destroyed first. That is what
// closes session fixation: a value planted in the browser before login can
// never be the value that identifies the account afterwards.
func (h *AuthHandlers) startSession(w http.ResponseWriter, r *http.Request, user models.User) bool {
	if old, err := r.Cookie(h.CookieName); err == nil && old.Value != "" {
		_ = h.Sessions.Delete(old.Value)
	}
	sess, err := h.Sessions.Create(user.ID)
	if err != nil {
		httpx.WriteError(w, models.ErrInternal, "could not start session")
		return false
	}
	http.SetCookie(w, &http.Cookie{
		Name:     h.CookieName,
		Value:    sess.ID,
		Path:     "/",
		Expires:  sess.ExpiresAt,
		HttpOnly: true,
		Secure:   h.CookieSecure,
		SameSite: http.SameSiteLaxMode,
	})
	return true
}
