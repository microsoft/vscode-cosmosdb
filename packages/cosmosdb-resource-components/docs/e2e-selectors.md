# E2E selectors

Recommended and legacy forms across all five APIs provide stable `data-testid` selectors for fields, native inputs,
dropdown buttons and options, radio buttons, checkboxes, actions, sections and messages. Existing element IDs and Data
Explorer `data-test` hooks are unchanged.

Scope locators to the form root. Its selector is the kebab-case provider key, such as `create-container-form`,
`legacy-create-container-form`, `delete-database-form` or `legacy-delete-database-form`. Common footer actions are
`form-submit` and `form-cancel`. Field selectors normalize existing element IDs to kebab-case: `collectionId` becomes
`collection-id`, `newDatabaseId` becomes `new-database-id`, and `confirmDatabaseId` becomes `confirm-database-id`.
Inputs, textareas, checkboxes and radios are tagged on their native control, not their Fluent wrapper:

```ts
const form = page.getByTestId("create-container-form");
await form.getByTestId("collection-id").fill("orders");
await form.getByTestId("throughput-setup-row-change").click();
await form.getByTestId("autoscale-ru-value-field").fill("2000");
await form.getByTestId("form-submit").click();
```

Repeated controls use row indices, for example `unique-key-0`, `vector-policy-path-1` and `full-text-path-1`. Indices
follow existing field IDs where available; newly indexed rows use one-based indices. They identify row positions, so
deleting an earlier row renumbers later rows. Scope shared controls such as `stopword-preset` to their
`full-text-path-section-1` region when multiple instances are rendered. Dropdown options render in a portal; locate them
from `page`, for example `page.getByTestId("existing-database-id-option-orders")`. Option suffixes preserve the option
value rather than translated display text.

Hosts composing exported primitives can set `testId` on `FormFrame`, `FormSection`, `SetupRow` and `ValidationCallout`.
`SetupRow` also derives `-summary`, `-note`, `-change`, `-status` and `-editor` selectors from that value.
