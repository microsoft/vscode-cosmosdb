/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    Button,
    Checkbox,
    InfoLabel,
    Input,
    Label,
    Link,
    makeStyles,
    Radio,
    RadioGroup,
    Text,
    tokens,
    useId,
} from '@fluentui/react-components';
import * as React from 'react';
import {
    AutoPilot,
    CollectionCreation,
    Links,
    ManualThroughput,
    getThroughputSummary,
    type CostEstimate,
    type FormatValues,
    type ThroughputSummaryStringKey,
} from '../../core/index.js';
import { SetupRow } from '../layout/SetupCard.js';
import { ValidationCallout } from '../layout/ValidationCallout.js';
import { testIdProps } from '../shared/testIds.js';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type ThroughputSetupRowSlot, type ThroughputSetupRowStyles } from '../styles/types.js';

/** The strings {@link ThroughputSetupRow} reads. */
export type ThroughputSetupRowStringKey =
    | ThroughputSummaryStringKey
    | 'setup.throughputLabel'
    | 'setup.change'
    | 'setup.editing'
    | 'setup.done'
    | 'setup.autoscaleHelper'
    | 'setup.manualHelper'
    | 'setup.requiredRu'
    | 'setup.sharedThroughputSummary'
    | 'setup.sharedThroughputNote'
    | 'throughput.autoscale'
    | 'throughput.manual'
    | 'throughput.minimumRu'
    | 'throughput.maximumRu'
    | 'throughput.costDisclaimer'
    | 'throughput.capacityCalculatorPrefix'
    | 'throughput.capacityCalculator'
    | 'addCollection.provisionDedicatedThroughput'
    | 'panel.containerLabel';

/** Existing shared-throughput database: the row offers "Provision dedicated throughput" in its editor. */
export interface SharedThroughputOptions {
    databaseId: string;
    dedicated: boolean;
    onDedicatedChange(dedicated: boolean): void;
}

export interface ThroughputSetupRowProps {
    t: (key: ThroughputSetupRowStringKey, values?: FormatValues) => string;
    mode: 'autoscale' | 'manual';
    value: number;
    costEstimate?: CostEstimate;
    /** Controlled: whether the editor is open. */
    editing: boolean;
    onEditingChange(editing: boolean): void;
    /** Range error for the RU input; shown after Done or once `showErrors` is set. */
    rangeError?: string;
    /** Shown even while the row is collapsed (e.g. the account's throughput cap). */
    blockingError?: string;
    /** Form-level submit attempted: show every pending error. */
    showErrors: boolean;
    requiresCostAcknowledgement: boolean;
    isCostAcknowledged: boolean;
    costAcknowledgementText?: string;
    /** Shown under the checkbox when the acknowledgement is missing on submit. */
    costAcknowledgementError?: string;
    /** Free-tier note under the RU input. */
    freeTierHint?: string;
    /** Set for an existing shared-throughput database. */
    shared?: SharedThroughputOptions;
    /** Upper bound of the autoscale input (e.g. 10,000 RU/s for unsharded collections and tables); unbounded by default. */
    maxRu?: number;
    /** The cost disclaimer info icon (hidden by default). */
    showCostDisclaimer?: boolean;
    /** The capacity calculator link (hidden by default). */
    showCapacityCalculatorLink?: boolean;
    onModeChange(mode: 'autoscale' | 'manual'): void;
    onValueChange(value: number): void;
    onCostAcknowledgedChange(isAcknowledged: boolean): void;
    styles?: ThroughputSetupRowStyles;
}

const useStyles = makeStyles<ThroughputSetupRowSlot>({
    editor: { display: 'flex', flexDirection: 'column', rowGap: tokens.spacingVerticalS },
    radios: { marginLeft: `calc(-1 * ${tokens.spacingHorizontalS})` },
    helper: { color: tokens.colorNeutralForeground3 },
    grid: {
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        columnGap: tokens.spacingHorizontalM,
        rowGap: tokens.spacingVerticalS,
        '@container (max-width: 360px)': { gridTemplateColumns: '1fr' },
    },
    field: { display: 'flex', flexDirection: 'column', rowGap: tokens.spacingVerticalXS, minWidth: 0 },
    input: { width: '100%' },
    checkbox: { marginLeft: `calc(-1 * ${tokens.spacingHorizontalS})` },
    actions: { display: 'flex', justifyContent: 'flex-end', marginTop: tokens.spacingVerticalS },
    secondaryText: { color: tokens.colorNeutralForeground3 },
});

/**
 * "Throughput" row of the "Recommended setup" card: a one-line summary with the estimated cost, and a compact editor behind
 * Change (Autoscale / Manual, Min and Max RU/s side by side, Done). With a shared-throughput database the editor holds
 * the "Provision dedicated throughput" checkbox instead.
 */
export const ThroughputSetupRow: React.FunctionComponent<ThroughputSetupRowProps> = ({
    t,
    mode,
    value,
    costEstimate,
    editing,
    onEditingChange,
    rangeError,
    blockingError,
    showErrors,
    requiresCostAcknowledgement,
    isCostAcknowledged,
    costAcknowledgementText,
    costAcknowledgementError,
    freeTierHint,
    shared,
    maxRu,
    showCostDisclaimer = false,
    showCapacityCalculatorLink = false,
    onModeChange,
    onValueChange,
    onCostAcknowledgedChange,
    styles,
}: ThroughputSetupRowProps) => {
    const classes = useSlotClassNames('throughputSetupRow', useStyles(), styles);
    const editorId = useId('throughput-editor');
    const helperId = useId('throughput-helper');
    const rangeErrorId = useId('throughput-range-error');
    const actionRef = React.useRef<HTMLButtonElement>(null);
    const valueRef = React.useRef<HTMLInputElement>(null);
    const dedicatedRef = React.useRef<HTMLInputElement>(null);
    const focusOnOpen = React.useRef(false);
    const [doneAttempted, setDoneAttempted] = React.useState(false);

    const usesSharedThroughput = !!shared && !shared.dedicated;
    const isAutoscale = mode === 'autoscale';
    const showRangeError = !!rangeError && (doneAttempted || showErrors);
    const containerLabelLower = t('panel.containerLabel').toLocaleLowerCase();

    React.useEffect(() => {
        if (editing && focusOnOpen.current) {
            focusOnOpen.current = false;
            (usesSharedThroughput ? dedicatedRef : valueRef).current?.focus();
        }
    }, [editing, usesSharedThroughput]);

    const open = (): void => {
        if (editing) {
            (usesSharedThroughput ? dedicatedRef : valueRef).current?.focus();
            return;
        }
        focusOnOpen.current = true;
        setDoneAttempted(false);
        onEditingChange(true);
    };

    const done = (): void => {
        if (!usesSharedThroughput && rangeError) {
            setDoneAttempted(true);
            valueRef.current?.focus();
            return;
        }
        onEditingChange(false);
        actionRef.current?.focus();
    };

    const summary = usesSharedThroughput
        ? {
              summary: t('setup.sharedThroughputSummary', { databaseId: shared.databaseId }),
              note: t('setup.sharedThroughputNote'),
          }
        : getThroughputSummary(t, { mode, value, costEstimate });

    const note =
        summary.note && showCostDisclaimer && !usesSharedThroughput ? (
            <InfoLabel
                infoButton={{ ...testIdProps(`throughput-setup-row-info-label-info`) }}
                data-testid="throughput-setup-row-info-label"
                size="small"
                weight="regular"
                info={t('throughput.costDisclaimer')}
            >
                {summary.note}
            </InfoLabel>
        ) : (
            summary.note
        );

    const onInput = (input: string): void => onValueChange(input === '' ? NaN : Number(input));
    const inputValue = Number.isFinite(value) ? value.toString() : '';

    const dedicatedCheckbox = shared && (
        <Checkbox
            input={{ ...testIdProps('provision-dedicated-throughput') }}
            ref={dedicatedRef}
            className={classes.checkbox}
            checked={shared.dedicated}
            label={t('addCollection.provisionDedicatedThroughput', { collectionName: containerLabelLower })}
            onChange={(_event, data) => shared.onDedicatedChange(data.checked === true)}
        />
    );

    return (
        <SetupRow
            testId="throughput-setup-row"
            label={t('setup.throughputLabel')}
            summary={summary.summary}
            note={note}
            editorId={editorId}
            actionRef={actionRef}
            action={{ label: t('setup.change'), editingLabel: t('setup.editing'), editing, onEdit: open }}
            status={
                blockingError && (
                    <ValidationCallout testId="throughput-blocking-error" severity="error" title={blockingError} />
                )
            }
            styles={styles?.setupRow}
        >
            <div className={classes.editor}>
                {dedicatedCheckbox}
                {!usesSharedThroughput && (
                    <>
                        <RadioGroup
                            data-testid="throughput-mode"
                            className={classes.radios}
                            layout="horizontal"
                            aria-label={t('setup.throughputLabel')}
                            aria-describedby={helperId}
                            value={mode}
                            onChange={(_event, data) => onModeChange(data.value === 'manual' ? 'manual' : 'autoscale')}
                        >
                            <Radio
                                input={{ ...testIdProps('autoscale-input') }}
                                id="Autoscale-input"
                                value="autoscale"
                                label={t('throughput.autoscale')}
                            />
                            <Radio
                                input={{ ...testIdProps('manual-input') }}
                                id="Manual-input"
                                value="manual"
                                label={t('throughput.manual')}
                            />
                        </RadioGroup>
                        <Text data-testid="throughput-helper" id={helperId} size={200} className={classes.helper}>
                            {isAutoscale ? t('setup.autoscaleHelper') : t('setup.manualHelper')}
                        </Text>
                        {showCapacityCalculatorLink && (
                            <Text
                                data-testid="throughput-setup-row-secondary-text"
                                size={200}
                                className={classes.secondaryText}
                            >
                                {t('throughput.capacityCalculatorPrefix')}{' '}
                                <Link
                                    data-testid="throughput-setup-row-link"
                                    inline
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    href={Links.capacityCalculator}
                                >
                                    {t('throughput.capacityCalculator')}
                                </Link>
                                .
                            </Text>
                        )}
                        <div className={classes.grid}>
                            {isAutoscale ? (
                                <>
                                    <div className={classes.field}>
                                        <Label htmlFor="autoscaleMinimumRu" weight="semibold">
                                            {t('throughput.minimumRu')}
                                        </Label>
                                        <Input
                                            input={{ ...testIdProps('autoscale-minimum-ru') }}
                                            id="autoscaleMinimumRu"
                                            className={classes.input}
                                            readOnly
                                            value={Number.isFinite(value) ? Math.round(value / 10).toString() : ''}
                                        />
                                    </div>
                                    <div className={classes.field}>
                                        <Label htmlFor="autoscaleRUValueField" weight="semibold">
                                            {t('throughput.maximumRu')}
                                        </Label>
                                        <Input
                                            input={{ ...testIdProps('autoscale-ru-value-field') }}
                                            id="autoscaleRUValueField"
                                            data-test="autoscaleRUInput"
                                            ref={valueRef}
                                            className={classes.input}
                                            type="number"
                                            step={AutoPilot.incrementStep}
                                            min={AutoPilot.throughput1K}
                                            max={maxRu}
                                            value={inputValue}
                                            aria-invalid={showRangeError ? true : undefined}
                                            aria-describedby={showRangeError ? rangeErrorId : undefined}
                                            onChange={(_event, data) => onInput(data.value)}
                                        />
                                    </div>
                                </>
                            ) : (
                                <div className={classes.field}>
                                    <Label htmlFor="manualRUValueField" weight="semibold">
                                        {t('setup.requiredRu')}
                                    </Label>
                                    <Input
                                        input={{ ...testIdProps('manual-ru-value-field') }}
                                        id="manualRUValueField"
                                        ref={valueRef}
                                        className={classes.input}
                                        type="number"
                                        step={ManualThroughput.step}
                                        min={ManualThroughput.min}
                                        value={inputValue}
                                        aria-invalid={showRangeError ? true : undefined}
                                        aria-describedby={showRangeError ? rangeErrorId : undefined}
                                        onChange={(_event, data) => onInput(data.value)}
                                    />
                                </div>
                            )}
                        </div>
                        {showRangeError && (
                            <ValidationCallout
                                testId="throughput-range-error"
                                id={rangeErrorId}
                                severity="error"
                                title={rangeError}
                            />
                        )}
                        {freeTierHint && (
                            <Text
                                data-testid="throughput-setup-row-secondary-text"
                                size={200}
                                className={classes.secondaryText}
                            >
                                {freeTierHint}
                            </Text>
                        )}
                        {requiresCostAcknowledgement && value > CollectionCreation.DefaultCollectionRUs100K && (
                            <>
                                <Checkbox
                                    input={{ ...testIdProps('throughput-cost-acknowledgement') }}
                                    id="throughputCostAcknowledgement"
                                    className={classes.checkbox}
                                    checked={isCostAcknowledged}
                                    label={costAcknowledgementText}
                                    onChange={(_event, data) => onCostAcknowledgedChange(data.checked === true)}
                                />
                                {costAcknowledgementError && !isCostAcknowledged && (
                                    <ValidationCallout
                                        testId="throughput-cost-acknowledgement-error"
                                        severity="error"
                                        title={costAcknowledgementError}
                                    />
                                )}
                            </>
                        )}
                    </>
                )}
                <div className={classes.actions}>
                    <Button data-testid="throughput-done" onClick={done}>
                        {t('setup.done')}
                    </Button>
                </div>
            </div>
        </SetupRow>
    );
};
