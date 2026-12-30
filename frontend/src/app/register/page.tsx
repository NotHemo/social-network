"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

import { api, ApiError } from "@/lib/apiClient";
import { dateFromYMD, maskYMD } from "@/lib/dateFormat";
import { useAuth, type CurrentUser } from "@/context/AuthContext";
import { AuthAside } from "@/components/AuthAside";

// Mirrors the server's rules so the user is told before a round trip. The
// server still re-checks everything; this only saves the trip.
// Dot-atom local part (no leading, trailing or doubled dot) and a domain of
// hyphen-free-edged labels ending in a 2+ letter TLD. Written as a regex
// literal on purpose: inside a template literal `\.` collapses to `.`, which
// silently matched any character and let "a@bXcom" through.
const EMAIL_RE =
  /^[A-Za-z0-9!#$%&'*+\/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+\/=?^_`{|}~-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;
// The server's maxEmailLen.
const EMAIL_MAX = 50;
const NAME_ALLOWED_RE = /^[\p{L}\p{Nd} '-]+$/u;
const MIN_AGE = 18;
// The server's floor for a plausible birth year; see validDateOfBirth.
const MIN_BIRTH_YEAR = 1900;
const DOB_FORMAT_ERROR = "Date of birth must be a valid past date in YYYY-MM-DD format.";
const PASSWORD_MIN = 8;
// bcrypt hashes the first 72 bytes and ignores the rest, which is the
// backend's limit too. The old cap of 16 turned a perfectly good passphrase
// into an error for no reason.
const PASSWORD_MAX = 72;

// How the two name fields differ. A first name has to read as a name; a
// surname is looser, because "3rd" and "123" are things people are actually
// registered under. Mirrors nameRules on the server.
const FIRST_NAME_RULES = { allowLeadingDigit: false, requireLetter: true };
const LAST_NAME_RULES = { allowLeadingDigit: true, requireLetter: false };

// Mirrors emailProblem on the server, message for message. Checked on the
// trimmed text, the way the server trims before it validates.
function emailProblem(value: string): string {
  const email = value.trim();
  if (!email) return "Email is required";
  if (email.length > EMAIL_MAX) return `Email must be ${EMAIL_MAX} characters or fewer`;
  if (!EMAIL_RE.test(email)) return "Enter a valid email address, like name@example.com";
  const local = email.slice(0, email.lastIndexOf("@"));
  // "12345@example.com" is well formed but not an address anyone registers
  // with; ask for at least one letter before the @.
  if (!/[A-Za-z]/.test(local)) return "The part before @ must contain at least one letter";
  return "";
}

function nameProblem(
  value: string,
  label: string,
  rules: { allowLeadingDigit: boolean; requireLetter: boolean },
): string {
  const name = value.trim();
  if (!name) return `${label} is required`;
  if (name.length > 50) return `${label} must be 50 characters or fewer`;
  if (!rules.allowLeadingDigit && /^\p{Nd}/u.test(name)) {
    return `${label} cannot start with a number`;
  }
  if (!NAME_ALLOWED_RE.test(name)) {
    return `${label} may only contain letters, numbers, spaces, hyphens and apostrophes`;
  }
  if (rules.requireLetter && !/\p{L}/u.test(name)) {
    return `${label} must contain a letter`;
  }
  // Even the loose rules need something to hold on to, so a name of only
  // hyphens or apostrophes is still refused.
  if (!/[\p{L}\p{Nd}]/u.test(name)) {
    return `${label} must contain a letter or a number`;
  }
  return "";
}

// Mirrors validDateOfBirth and oldEnough on the server. The shape must be
// exactly YYYY-MM-DD, the day must exist on the calendar (dateFromYMD rejects
// 2023-02-30 rather than rolling it into March), and it must be strictly
// before today. Age is checked last, with calendar arithmetic rather than
// dividing by 365, so a 29 Feb birthday turns 18 on the date both sides agree.
function dateOfBirthProblem(value: string): string {
  if (!value) return "Date of birth is required";
  const dob = dateFromYMD(value);
  if (!dob || dob.getFullYear() < MIN_BIRTH_YEAR) return DOB_FORMAT_ERROR;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (dob >= today) return DOB_FORMAT_ERROR;
  const eighteenth = new Date(dob);
  eighteenth.setFullYear(eighteenth.getFullYear() + MIN_AGE);
  if (eighteenth > new Date()) return `You must be at least ${MIN_AGE} years old`;
  return "";
}

export default function RegisterPage() {
  const router = useRouter();
  const { user, loading, setUser } = useAuth();

  useEffect(() => {
    if (!loading && user) router.replace("/");
  }, [loading, user, router]);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  // Held as the typed YYYY-MM-DD text, which is also what the API gets.
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [nickname, setNickname] = useState("");
  const [aboutMe, setAboutMe] = useState("");
  const [avatar, setAvatar] = useState<File | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  type NickState = "idle" | "checking" | "available" | "taken" | "error";
  // The answer is stored against the value it was asked about, so "checking"
  // is derived — it simply means no answer has come back for what is in the
  // box right now. Nothing has to be set synchronously when the field
  // changes, which is what the set-state-in-effect rule is about.
  const [nickAnswer, setNickAnswer] =
    useState<{ value: string; status: Exclude<NickState, "idle" | "checking"> } | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);

  // Object URLs leak until revoked. Picking a file is a real user event, so
  // the URL is created and the previous one released right there rather than
  // in an effect that would have to set state synchronously to keep up.
  const [preview, setPreview] = useState<string | null>(null);
  function chooseAvatar(file: File | null) {
    // Outside the state updater on purpose: StrictMode may invoke an updater
    // twice, which would mint two URLs and leak one.
    if (preview) URL.revokeObjectURL(preview);
    setPreview(file ? URL.createObjectURL(file) : null);
    setAvatar(file);
  }

  // Falls back to the initials of whatever has been typed so far.
  const initials = useMemo(() => {
    const a = [...firstName.trim()][0] ?? "";
    const b = [...lastName.trim()][0] ?? "";
    return (a + b).toUpperCase();
  }, [firstName, lastName]);

  const nickValue = nickname.trim();
  const nickTooLong = nickValue.length > 50;

  const nickStatus: NickState = !nickValue
    ? "idle"
    : nickTooLong
      ? "error"
      : nickAnswer?.value === nickValue
        ? nickAnswer.status
        : "checking";

  // Debounced so typing a nickname is one request, not one per keystroke.
  // The `ignore` flag drops responses from a superseded query, so a slow
  // early reply cannot overwrite the answer for what is now in the box.
  useEffect(() => {
    if (!nickValue || nickTooLong) return;

    let ignore = false;
    const timer = setTimeout(() => {
      api
        .get<{ available: boolean }>(
          `/api/auth/nickname-available?nickname=${encodeURIComponent(nickValue)}`,
        )
        .then((res) => {
          if (!ignore) {
            setNickAnswer({ value: nickValue, status: res.available ? "available" : "taken" });
          }
        })
        .catch(() => {
          if (!ignore) setNickAnswer({ value: nickValue, status: "error" });
        });
    }, 450);

    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [nickValue, nickTooLong]);

  // Shown live under the field so the rules are visible while typing
  // rather than only after a failed submit.
  const passwordChecks = [
    {
      label: `${PASSWORD_MIN}–${PASSWORD_MAX} characters`,
      ok: password.length >= PASSWORD_MIN && password.length <= PASSWORD_MAX,
    },
    { label: "a lowercase letter", ok: /\p{Ll}/u.test(password) },
    { label: "an uppercase letter", ok: /\p{Lu}/u.test(password) },
    { label: "a number", ok: /\p{Nd}/u.test(password) },
    { label: "a symbol", ok: /[^\p{Ll}\p{Lu}\p{Nd}\s]/u.test(password) },
  ];
  const passwordOK = passwordChecks.every((c) => c.ok);

  const problems: Record<string, string> = {
    firstName: nameProblem(firstName, "First name", FIRST_NAME_RULES),
    lastName: nameProblem(lastName, "Last name", LAST_NAME_RULES),
    email: emailProblem(email),
    dateOfBirth: dateOfBirthProblem(dateOfBirth.trim()),
    password: passwordOK ? "" : "Password does not meet every requirement below",
    confirm: confirm !== password ? "Passwords do not match" : "",
    nickname: nickStatus === "taken" ? "That nickname is already taken" : "",
  };
  const firstProblem = Object.values(problems).find(Boolean) ?? "";


  const show = (field: string) => (touched[field] ? problems[field] : "");
  const blur = (field: string) => () => setTouched((t) => ({ ...t, [field]: true }));

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setTouched({
      firstName: true, lastName: true, email: true,
      dateOfBirth: true, password: true, confirm: true,
    });
    if (firstProblem) {
      setError(firstProblem);
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      // Register first — /api/uploads requires a session, and there isn't
      // one until this call sets the cookie. Avatar goes on right after,
      // via the same profile-update path the profile page uses.
      let created = await api.post<CurrentUser>("/api/auth/register", {
        email: email.trim(),
        password,
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        date_of_birth: dateOfBirth.trim(),
        nickname: nickname.trim() === "" ? null : nickname.trim(),
        about_me: aboutMe.trim() === "" ? null : aboutMe.trim(),
      });

      if (avatar) {
        // The account exists from this point on, so a picture that will not
        // upload must not undo it. Previously the throw landed in the catch
        // below, the form showed "Something went wrong" over an account that
        // had in fact been created, and pressing Register again answered
        // "Email is already registered" -- a dead end. Sign them in instead;
        // the avatar can be set from the profile page.
        try {
          const { path } = await api.upload("avatar", avatar);
          created = await api.patch<CurrentUser>(`/api/users/${created.id}`, { avatar_path: path });
        } catch {
          // Deliberately ignored: having the account matters more.
        }
      }

      setUser(created);
      router.push("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-split auth-split--register">
      <AuthAside />

      <form className="auth-form auth-form--register" onSubmit={handleSubmit} noValidate>
      <span className="auth-form__corners" aria-hidden="true" />

      <div className="auth-form__inner">

        <div className="auth-form__head">
          <div className="auth-form__banner">
            <h1>Register</h1>
          </div>
          <p className="auth-form__status">
            <span className="auth-form__status-dot" />
            System &middot; new record
          </p>
        </div>

        {error && <p className="auth-form__error">{error}</p>}

        {/* Avatar leads, and falls back to the typed initials so the slot is
            never an empty hole while the form is filled in. Framed as a panel
            like the fields below. Not "sys-avatar": that class is the bordered
            avatar frame used across the app, and on this wrapper it drew a
            padding-less border tight around the button. */}
        <div className="auth-form__panel sys-avatar-field">
          <span className="sys-avatar__disc" aria-hidden="true">
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt="" />
            ) : (
              <span className="sys-avatar__initials">{initials || "?"}</span>
            )}
          </span>

          <div className="sys-avatar__controls">
            <label className="sys-btn sys-avatar__pick">
              {avatar ? "Change avatar" : "Choose avatar"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/gif"
                onChange={(e) => chooseAvatar(e.target.files?.[0] ?? null)}
              />
            </label>
            {avatar && (
              <button
                type="button"
                className="sys-btn sys-btn--ghost sys-btn--sm"
                onClick={() => chooseAvatar(null)}
              >
                Remove
              </button>
            )}
            <span className="sys-avatar__hint">
              {avatar ? avatar.name : "Optional | JPEG, PNG or GIF"}
            </span>
          </div>
        </div>

        <div className="auth-form__panel">
          <div className="auth-form__row">
            <label>
              <span>
                <span className="auth-form__tick" />
                First name
              </span>
              <input
                type="text"
                required
                autoComplete="given-name"
                maxLength={50}
                value={firstName}
                onBlur={blur("firstName")}
                onChange={(e) => setFirstName(e.target.value)}
              />
              {show("firstName") && <span className="sys-field-error">{show("firstName")}</span>}
            </label>

            <label>
              <span>
                <span className="auth-form__tick" />
                Last name
              </span>
              <input
                type="text"
                required
                autoComplete="family-name"
                maxLength={50}
                value={lastName}
                onBlur={blur("lastName")}
                onChange={(e) => setLastName(e.target.value)}
              />
              {show("lastName") && <span className="sys-field-error">{show("lastName")}</span>}
            </label>
          </div>

          <label>
            <span>
              <span className="auth-form__tick" />
              Email
            </span>
            <input
              type="email"
              required
              autoComplete="email"
              maxLength={EMAIL_MAX}
              placeholder="you@example.com"
              value={email}
              onBlur={blur("email")}
              onChange={(e) => setEmail(e.target.value)}
            />
            {show("email") && <span className="sys-field-error">{show("email")}</span>}
          </label>

          <label>
            <span>
              <span className="auth-form__tick" />
              Date of birth
            </span>
            <input
              type="text"
              required
              inputMode="numeric"
              autoComplete="bday"
              placeholder="YYYY-MM-DD"
              maxLength={10}
              value={dateOfBirth}
              onBlur={blur("dateOfBirth")}
              onChange={(e) => setDateOfBirth(maskYMD(e.target.value))}
            />
            {show("dateOfBirth") && <span className="sys-field-error">{show("dateOfBirth")}</span>}
          </label>

          <label>
            <span>
              <span className="auth-form__tick" />
              Password
              <button
                type="button"
                className="auth-form__reveal"
                onClick={() => setShowPassword((v) => !v)}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </span>
            <input
              type={showPassword ? "text" : "password"}
              required
              autoComplete="new-password"
              maxLength={PASSWORD_MAX}
              placeholder={`${PASSWORD_MIN}–${PASSWORD_MAX} chars, mixed case, number, symbol`}
              value={password}
              onBlur={blur("password")}
              onChange={(e) => setPassword(e.target.value)}
            />
            {show("password") && <span className="sys-field-error">{show("password")}</span>}
            <ul className="sys-pwreq">
              {passwordChecks.map((c) => (
                <li key={c.label} className={c.ok ? "is-met" : ""}>
                  {c.label}
                </li>
              ))}
            </ul>
          </label>

          <label>
            <span>
              <span className="auth-form__tick" />
              Confirm password
            </span>
            <input
              type={showPassword ? "text" : "password"}
              required
              autoComplete="new-password"
              maxLength={PASSWORD_MAX}
              placeholder="Repeat your password"
              value={confirm}
              onBlur={blur("confirm")}
              onChange={(e) => setConfirm(e.target.value)}
            />
            {show("confirm") && <span className="sys-field-error">{show("confirm")}</span>}
          </label>
        </div>

        <div className="auth-form__panel auth-form__panel--optional">
          <label>
            <span>
              <span className="auth-form__tick auth-form__tick--optional" />
              Nickname
            </span>
            <input
              type="text"
              maxLength={50}
              placeholder="How you'll appear to others"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
            />
            {nickStatus !== "idle" && (
              <ul className="sys-pwreq">
                <li
                  className={
                    nickStatus === "available"
                      ? "is-met"
                      : nickStatus === "taken"
                        ? "is-taken"
                        : ""
                  }
                >
                  {nickStatus === "checking" && "checking availability…"}
                  {nickStatus === "available" && "this nickname is available"}
                  {nickStatus === "taken" && "this nickname is already taken"}
                  {nickStatus === "error" && "could not check right now"}
                </li>
              </ul>
            )}
          </label>

          <label>
            <span>
              <span className="auth-form__tick auth-form__tick--optional" />
              About me
            </span>
            <textarea
              rows={3}
              maxLength={1000}
              placeholder="A sentence or two about you"
              value={aboutMe}
              onChange={(e) => setAboutMe(e.target.value)}
            />
          </label>
        </div>

        <button type="submit" disabled={submitting}>
          {submitting ? "Creating\u2026" : "Create account"}
        </button>

        <p className="auth-form__switch">
          Already have an account? <Link href="/login">Log in</Link>
        </p>
        </div>
      </form>
    </div>
  );
}
