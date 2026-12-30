// The brand half of the auth screens, shared by login and register so the
// gate artwork lives in one place.

export function AuthAside() {
  return (
    <aside className="auth-split__brand" aria-hidden="true">
      <div className="auth-split__mark">
        <span className="auth-split__sigil" />
        <span className="auth-split__wordmark">Monarch Network</span>
      </div>

      {/* The gate: concentric angular rings around crossed daggers. The
          SVG so it inherits the palette and costs no request. */}
      <div className="auth-split__gate">
        <svg viewBox="0 0 320 320" role="presentation" focusable="false">
          <defs>
            <radialGradient id="gate-core" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="var(--ice-hot)" stopOpacity="0.35" />
              <stop offset="60%" stopColor="var(--ice)" stopOpacity="0.12" />
              <stop offset="100%" stopColor="var(--ice)" stopOpacity="0" />
            </radialGradient>
          </defs>

          <circle cx="160" cy="160" r="120" fill="url(#gate-core)" />

          <g className="auth-split__ring auth-split__ring--slow">
            <rect x="45" y="45" width="230" height="230" transform="rotate(45 160 160)" />
          </g>
          <g className="auth-split__ring auth-split__ring--fast">
            <rect x="80" y="80" width="160" height="160" transform="rotate(45 160 160)" />
          </g>

          <circle className="auth-split__orbit" cx="160" cy="160" r="96" />
          <circle className="auth-split__orbit" cx="160" cy="160" r="58" />

          {/* Hemo's crossed-daggers artwork, tinted into the palette in CSS. The
              float lives on the wrapper so the image keeps its own geometry. */}
          <g className="auth-split__daggers">
            <image
              className="auth-split__daggers-art"
              href="/venom-fang-knight-killer.png"
              x="62"
              y="72"
              width="196"
              height="176"
            />
          </g>

          <circle className="auth-split__spark" cx="160" cy="64" r="4" />
          <circle className="auth-split__spark" cx="256" cy="160" r="3" />
          <circle className="auth-split__spark" cx="160" cy="218" r="2.5" />
        </svg>
      </div>

      <div className="auth-split__copy">
        <p className="sys-subtitle auth-split__eyebrow">System &middot; Access terminal</p>
        <h2 className="auth-split__headline">Your system, in real time.</h2>
        <ul className="auth-split__list">
          <li>
            <span className="auth-split__key">Follow</span>
            posts from the people you follow, public or private
          </li>
          <li>
            <span className="auth-split__key">Groups</span>
            create a guild, invite members, run events
          </li>
          <li>
            <span className="auth-split__key">Chat</span>
            private and group messages, delivered live
          </li>
        </ul>
      </div>
    </aside>
  );
}
