/** Tailwind v3 pinned toolchain (local build, no CDN).
 * Semantic tokens mirror the FAYQ identity (obsidian / cyan / white / ice /
 * charcoal). Colors stay centrally defined in styles.css so owner review
 * revises one file; this config only maps roles to those variables.
 * @type {import('tailwindcss').Config}
 */
const token = (varName) => ({ opacityValue }) => {
  if (opacityValue === undefined) return `var(${varName})`;
  const num = Number(opacityValue);
  const pct = Number.isFinite(num) ? `${Math.round(num * 1000) / 10}%` : `calc(${opacityValue} * 100%)`;
  return `color-mix(in srgb, var(${varName}) ${pct}, transparent)`;
};

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: token('--color-primary'),
          hover: token('--color-primary-hover'),
          pressed: token('--color-primary-pressed'),
          strong: token('--color-primary-strong'),
          ink: token('--color-primary-ink'),
        },
        obsidian: token('--fayq-obsidian'),
        'cyan-brand': token('--fayq-cyan'),
        ice: token('--fayq-ice'),
        charcoal: token('--fayq-charcoal'),
        ink: token('--color-ink'),
        canvas: token('--color-bg'),
        surface: token('--color-surface'),
        elevated: token('--color-elevated'),
        interactive: token('--color-interactive'),
        field: token('--color-field'),
        selected: token('--color-selected'),
        disabled: token('--color-disabled'),
        muted: token('--color-muted'),
        border: { DEFAULT: token('--color-border'), strong: token('--color-border-strong') },
        accent: { DEFAULT: token('--color-accent'), ink: token('--color-accent-ink') },
        admin: {
          DEFAULT: token('--color-admin-accent'),
          ink: token('--color-admin-accent-ink'),
          hover: token('--color-admin-hover'),
          pressed: token('--color-admin-pressed'),
          surface: token('--color-admin-surface'),
          selected: token('--color-admin-selected'),
          border: token('--color-admin-border'),
        },
        focus: token('--color-focus'),
        success: { fg: token('--color-success-fg'), bg: token('--color-success-bg') },
        pending: { fg: token('--color-pending-fg'), bg: token('--color-pending-bg') },
        error: { fg: token('--color-error-fg'), bg: token('--color-error-bg') },
        info: { fg: token('--color-info-fg'), bg: token('--color-info-bg') },
        player: {
          DEFAULT: token('--color-player'),
          text: token('--color-player-text'),
          surface: token('--color-player-surface'),
          elevated: token('--color-player-elevated'),
          border: token('--color-player-border'),
          muted: token('--color-player-muted'),
        },
        scrim: token('--color-scrim'),
      },
      fontFamily: {
        display: ['"Plus Jakarta Sans"', 'Inter', '"Segoe UI"', 'Arial', 'sans-serif'],
        arabic: ['Cairo', '"Segoe UI"', 'Tahoma', 'Arial', 'sans-serif'],
        latin: ['Inter', '"Segoe UI"', 'Arial', 'sans-serif'],
      },
      borderRadius: { card: '12px', control: '8px' },
      boxShadow: {
        rest: 'var(--shadow-rest)',
        lift: 'var(--shadow-lift)',
      },
      maxWidth: { content: '1200px' },
    },
  },
  plugins: [],
};
