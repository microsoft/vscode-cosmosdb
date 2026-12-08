# Styling

Every form and field takes a `styles` object: class names keyed by the component's slots. Create them in the host with
`makeStyles` from the same `@fluentui/react-components`, so Griffel's `mergeClasses` resolves conflicts in the host's
favour. Forms pass their `fields.*` entries down to the fields they render.

```tsx
import { makeStyles } from "@fluentui/react-components";
import { CreateContainerForm, type CreateContainerFormStyles } from "@azure/cosmosdb-resource-components/nosql";

const useStyles = makeStyles({
  body: { paddingLeft: "34px", paddingRight: "34px" },
  ruInput: { width: "200px" },
});

const classes = useStyles();
const styles: CreateContainerFormStyles = {
  body: classes.body,
  fields: { throughput: { input: classes.ruInput } },
};
<CreateContainerForm controller={controller} styles={styles} />;
```

## Styling every form at once

Wrap the forms in `ResourceCreatorStylesProvider`:

```tsx
<ResourceCreatorStylesProvider styles={{ createContainerForm: { body: classes.body }, throughputField: { root: x } }}>
  ...
</ResourceCreatorStylesProvider>
```

## Precedence

Lowest first:

1. Package defaults.
2. Provider component entry (for example `throughputField`).
3. Provider form `fields` entry (for example `createContainerForm.fields.throughput`).
4. The `styles` prop.

All slot types are exported (`CreateContainerFormStyles`, `ThroughputFieldStyles`, `FullTextPolicyFieldStyles` with
nested `stopwordSettings`, `DeleteFormStyles`, `ResourceCreatorStyles`, and so on). See
`src/shared/ui/styles/types.ts`.

## Slots

| Component                                    | Slots                                                                                          |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `CreateDatabaseForm`                         | `root` `body` `messageBar` `spinner` `footer` `status`; `fields.databaseId` (a `NameField`)    |
| `CreateContainerForm`                        | the above + `layout` `formColumn`; `fields.*` (`database`, `throughput`, `partitionKey`, ...)  |
| `LegacyCreateContainerForm`                  | the chrome slots + `accordion` `vectorSection`; `fields.*` for each field it renders           |
| `ThroughputSetupRow`                         | `editor` `radios` `helper` `grid` `field` `input` `checkbox` `actions` ...; `setupRow.*`       |
| `PartitionKeySetupRow`                       | `root` `keyRow` `input` `guidance` `levels` `levelRow` `levelError` ...; `setupRow.*`          |
| `ValidationCallout`                          | `root` `icon` `title` `message`                                                                |
| `DeleteDatabaseForm` / `DeleteContainerForm` | the chrome slots; `fields.*` (pickers, `target` row, `confirmId`, `feedback`)                  |
| Legacy delete forms                          | the chrome slots; `fields.*` (pickers, `copyableId`, `confirmId`, `feedback`)                  |
| `ThroughputField`                            | `root` `section` `autoscaleRow` `minimumRu` `minimumRuValue` `multiplier` `autoscaleInput` ... |
| `VectorPolicyField`                          | `root` `entry` `header` `indexOptions` `dropdown` `addButton` `infoField`                      |
| `FullTextPolicyField`                        | `root` `defaultLanguage` `dropdown` `pathInput` ... ; `stopwordSettings.*`                     |

Other APIs follow the same pattern with their own form names. See the API README for the exported `*Styles` types.

## Panel spacing

The Portal host uses the package default spacing. Data Explorer passes its gutters through `styles` (for example `body`
padding). In the playground, switching hosts changes routing and host behavior, not body or footer gutters.
