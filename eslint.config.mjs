import next from "eslint-config-next";

// Physical direction utilities break RTL. Use logical ones: ms-/me-/ps-/pe-/start-/end-/text-start/text-end.
const PHYSICAL =
  /(^|\s)-?(ml|mr|pl|pr|left|right|rounded-l|rounded-r|border-l|border-r|text-left|text-right)(-|\s|$)/;

const config = [
  ...next,
  {
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: `JSXAttribute[name.name=/^(className|class)$/] Literal[value=${PHYSICAL}], JSXAttribute[name.name=/^(className|class)$/] TemplateElement[value.raw=${PHYSICAL}], CallExpression[callee.name=/^(cn|clsx|cva|twMerge)$/] Literal[value=${PHYSICAL}]`,
          message:
            "Use logical Tailwind classes (ms-/me-/ps-/pe-/start-/end-/text-start/text-end) for RTL.",
        },
      ],
    },
  },
  {
    // PDF templates are standalone HTML documents rendered by Chromium in the worker, not Next pages.
    files: ["src/pdf/**"],
    rules: { "@next/next/no-head-element": "off", "@next/next/no-img-element": "off" },
  },
  {
    ignores: [
      "src/generated/**",
      ".next/**",
      "dist/**",
      ".claude/**",
      "coverage/**",
      "playwright-report/**",
      "test-results/**",
      "public/sw.js",
    ],
  },
];

export default config;
