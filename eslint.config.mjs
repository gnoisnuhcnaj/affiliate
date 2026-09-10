import coreWebVitals from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

// eslint-config-next@16 ships native ESLint flat config arrays — no FlatCompat.
const eslintConfig = [
  ...coreWebVitals,
  ...typescript,
  {
    // react-hooks v7 ships compiler-era rules that flag pre-existing sync
    // setState-in-effect patterns across stable, already-QC'd components —
    // including vendored shadcn/ui files (ui/carousel.tsx, use-mobile.ts)
    // we must not hand-edit. Keep visible as warnings until a dedicated
    // cleanup pass instead of blocking every lint run.
    rules: {
      "react-hooks/set-state-in-effect": "warn",
    },
  },
  {
    // ReUI primitives are vendored from the registry: their internals ship as
    // authored upstream, and editing them would break the next `shadcn add`.
    // The `refs` rule fires on their keyboard-navigation plumbing, which is
    // correct there but not something to fork — so it is downgraded, not fixed.
    files: ["components/reui/**/*.tsx"],
    rules: {
      "react-hooks/refs": "warn",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      ".claude/worktrees/**",
      ".agents/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
    ],
  },
];

export default eslintConfig;
