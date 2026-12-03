// Mirrors Data Explorer's .eslintrc.js. Named .cjs because this package is "type": "module".
module.exports = {
  root: true,
  env: {
    browser: true,
    es6: true,
  },
  plugins: ["@typescript-eslint", "no-null", "prefer-arrow", "react-hooks"],
  extends: ["eslint:recommended", "plugin:@typescript-eslint/recommended"],
  globals: {
    Atomics: "readonly",
    SharedArrayBuffer: "readonly",
  },
  parser: "@typescript-eslint/parser",
  parserOptions: {
    project: ["./tsconfig.json"],
    tsconfigRootDir: __dirname,
    ecmaFeatures: {
      jsx: true,
    },
    ecmaVersion: 2018,
    sourceType: "module",
  },
  overrides: [
    {
      // One entry for every host: Fluent UI v9 only, and the host supplies its own Cosmos DB client.
      files: ["src/**/*.{ts,tsx}"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            paths: [
              { name: "@fluentui/react", message: "The package is Fluent UI v9 only (@fluentui/react-components)." },
              { name: "@azure/cosmos", message: "Use the structural CosmosClientLike; the host passes its client." },
            ],
            patterns: [
              { group: ["@fluentui/react/*"], message: "The package is Fluent UI v9 only." },
              { group: ["@azure/cosmos/*"], message: "Use the structural CosmosClientLike." },
            ],
          },
        ],
      },
    },
    {
      // The entries never import each other; shared code imports neither entry (see test/importGraph.test.ts).
      files: ["src/shared/**/*.{ts,tsx}"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            paths: [
              { name: "@fluentui/react", message: "The package is Fluent UI v9 only (@fluentui/react-components)." },
              { name: "@azure/cosmos", message: "Use the structural CosmosClientLike; the host passes its client." },
            ],
            patterns: [
              { group: ["@fluentui/react/*"], message: "The package is Fluent UI v9 only." },
              { group: ["@azure/cosmos/*"], message: "Use the structural CosmosClientLike." },
              {
                group: ["**/nosql/**", "**/cassandra/**", "**/mongo/**", "**/gremlin/**", "**/tables/**"],
                message: "src/shared must not import an entry.",
              },
            ],
          },
        ],
      },
    },
    {
      files: ["src/nosql/**/*.{ts,tsx}"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            paths: [
              { name: "@fluentui/react", message: "The package is Fluent UI v9 only (@fluentui/react-components)." },
              { name: "@azure/cosmos", message: "Use the structural CosmosClientLike; the host passes its client." },
            ],
            patterns: [
              { group: ["@fluentui/react/*"], message: "The package is Fluent UI v9 only." },
              { group: ["@azure/cosmos/*"], message: "Use the structural CosmosClientLike." },
              { group: ["**/cassandra/**"], message: "/nosql must not import /cassandra; share code via src/shared." },
              { group: ["**/mongo/**"], message: "/nosql must not import /mongo; share code via src/shared." },
              { group: ["**/gremlin/**"], message: "/nosql must not import /gremlin; share code via src/shared." },
              { group: ["**/tables/**"], message: "/nosql must not import /tables; share code via src/shared." },
            ],
          },
        ],
      },
    },
    {
      files: ["src/cassandra/**/*.{ts,tsx}"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            paths: [
              { name: "@fluentui/react", message: "The package is Fluent UI v9 only (@fluentui/react-components)." },
              { name: "@azure/cosmos", message: "Use the structural CosmosClientLike; the host passes its client." },
            ],
            patterns: [
              { group: ["@fluentui/react/*"], message: "The package is Fluent UI v9 only." },
              { group: ["@azure/cosmos/*"], message: "Use the structural CosmosClientLike." },
              { group: ["**/nosql/**"], message: "/cassandra must not import /nosql; share code via src/shared." },
              { group: ["**/mongo/**"], message: "/cassandra must not import /mongo; share code via src/shared." },
              { group: ["**/gremlin/**"], message: "/cassandra must not import /gremlin; share code via src/shared." },
              { group: ["**/tables/**"], message: "/cassandra must not import /tables; share code via src/shared." },
            ],
          },
        ],
      },
    },
    {
      files: ["src/mongo/**/*.{ts,tsx}"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            paths: [
              { name: "@fluentui/react", message: "The package is Fluent UI v9 only (@fluentui/react-components)." },
              { name: "@azure/cosmos", message: "Use the structural CosmosClientLike; the host passes its client." },
            ],
            patterns: [
              { group: ["@fluentui/react/*"], message: "The package is Fluent UI v9 only." },
              { group: ["@azure/cosmos/*"], message: "Use the structural CosmosClientLike." },
              { group: ["**/nosql/**"], message: "/mongo must not import /nosql; share code via src/shared." },
              { group: ["**/cassandra/**"], message: "/mongo must not import /cassandra; share code via src/shared." },
              { group: ["**/gremlin/**"], message: "/mongo must not import /gremlin; share code via src/shared." },
              { group: ["**/tables/**"], message: "/mongo must not import /tables; share code via src/shared." },
            ],
          },
        ],
      },
    },
    {
      files: ["src/gremlin/**/*.{ts,tsx}"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            paths: [
              { name: "@fluentui/react", message: "The package is Fluent UI v9 only (@fluentui/react-components)." },
              { name: "@azure/cosmos", message: "Use the structural CosmosClientLike; the host passes its client." },
            ],
            patterns: [
              { group: ["@fluentui/react/*"], message: "The package is Fluent UI v9 only." },
              { group: ["@azure/cosmos/*"], message: "Use the structural CosmosClientLike." },
              { group: ["**/nosql/**"], message: "/gremlin must not import /nosql; share code via src/shared." },
              {
                group: ["**/cassandra/**"],
                message: "/gremlin must not import /cassandra; share code via src/shared.",
              },
              { group: ["**/mongo/**"], message: "/gremlin must not import /mongo; share code via src/shared." },
              { group: ["**/tables/**"], message: "/gremlin must not import /tables; share code via src/shared." },
            ],
          },
        ],
      },
    },
    {
      files: ["src/tables/**/*.{ts,tsx}"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            paths: [
              { name: "@fluentui/react", message: "The package is Fluent UI v9 only (@fluentui/react-components)." },
              { name: "@azure/cosmos", message: "Use the structural CosmosClientLike; the host passes its client." },
            ],
            patterns: [
              { group: ["@fluentui/react/*"], message: "The package is Fluent UI v9 only." },
              { group: ["@azure/cosmos/*"], message: "Use the structural CosmosClientLike." },
              { group: ["**/nosql/**"], message: "/tables must not import /nosql; share code via src/shared." },
              { group: ["**/cassandra/**"], message: "/tables must not import /cassandra; share code via src/shared." },
              { group: ["**/mongo/**"], message: "/tables must not import /mongo; share code via src/shared." },
              { group: ["**/gremlin/**"], message: "/tables must not import /gremlin; share code via src/shared." },
            ],
          },
        ],
      },
    },
    {
      files: ["**/*.tsx"],
      extends: ["plugin:react/recommended"],
      plugins: ["react"],
    },
    {
      // Data Explorer uses eslint-plugin-jest; this package's tests run on Vitest.
      files: ["**/*.{test,spec}.{ts,tsx}"],
      extends: ["plugin:vitest/recommended"],
      plugins: ["vitest"],
    },
  ],
  rules: {
    "no-console": ["error", { allow: ["error", "warn", "dir"] }],
    curly: "error",
    "@typescript-eslint/switch-exhaustiveness-check": "error",
    "@typescript-eslint/no-unused-vars": "error",
    "@typescript-eslint/no-extraneous-class": "error",
    "@typescript-eslint/no-explicit-any": "error",
    "prefer-arrow/prefer-arrow-functions": ["error", { allowStandaloneDeclarations: true }],
    eqeqeq: "error",
    "react/display-name": "off",
    "react-hooks/rules-of-hooks": "warn",
    "react-hooks/exhaustive-deps": "warn",
    "no-restricted-syntax": [
      "error",
      {
        selector: "CallExpression[callee.object.name='JSON'][callee.property.name='stringify'] Identifier[name=/$err/]",
        message: "Do not use JSON.stringify(error). It will print '{}'",
      },
    ],
  },
  settings: {
    react: {
      version: "detect",
    },
  },
};
