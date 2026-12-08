/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    Checkbox,
    Field,
    InfoLabel,
    Input,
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
    FreeTierLimits,
    Links,
    ManualThroughput,
    type CostEstimate,
    type CoreTranslate,
} from '../../core/index.js';
import { testIdProps } from '../shared/testIds.js';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type ThroughputFieldSlot, type ThroughputFieldStyles } from '../styles/types.js';

export interface LegacyThroughputFieldProps {
    t: CoreTranslate;
    /** "Database" or "Container" label used in headers and aria labels. */
    resourceLabel: string;
    mode: 'autoscale' | 'manual';
    value: number;
    /** Unsharded containers are limited to 10,000 RU/s (always sharded for NoSQL). */
    isSharded: boolean;
    costEstimate?: CostEstimate;
    requiresCostAcknowledgement: boolean;
    isCostAcknowledged: boolean;
    costAcknowledgementText?: string;
    /** Shown under the RU input (throughput-cap breach, or range errors after a submit attempt). */
    errorMessage?: string;
    /** Free-tier note on the manual input when the value exceeds the free allowance. */
    showFreeTierExceedThroughputTooltip: boolean;
    onModeChange(mode: 'autoscale' | 'manual'): void;
    onValueChange(value: number): void;
    onCostAcknowledgedChange(isAcknowledged: boolean): void;
    styles?: ThroughputFieldStyles;
}

const useStyles = makeStyles<ThroughputFieldSlot>({
    root: {
        display: 'flex',
        flexDirection: 'column',
        rowGap: tokens.spacingVerticalM,
    },
    section: {
        display: 'flex',
        flexDirection: 'column',
        rowGap: tokens.spacingVerticalM,
    },
    autoscaleRow: {
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'flex-start',
        columnGap: tokens.spacingHorizontalM,
        rowGap: tokens.spacingVerticalS,
    },
    minimumRu: {
        display: 'flex',
        flexDirection: 'column',
        rowGap: tokens.spacingVerticalXXS,
    },
    minimumRuValue: {
        display: 'flex',
        alignItems: 'center',
        minHeight: '32px',
        minWidth: '70px',
    },
    multiplier: {
        display: 'flex',
        alignItems: 'center',
        minHeight: '32px',
        // Aligns the "x 10 =" text with the inputs below the field labels.
        marginTop: '24px',
        color: tokens.colorNeutralForeground2,
    },
    autoscaleInput: {
        width: '140px',
    },
    manualInput: {
        maxWidth: '300px',
    },
    secondaryText: {
        color: tokens.colorNeutralForeground2,
    },
    infoField: {
        display: 'flex',
        flexDirection: 'column',
        rowGap: tokens.spacingVerticalXXS,
    },
});

interface InfoFieldProps {
    testId: string;
    className: string;
    label: string;
    info: string;
    labelId: string;
    /** Set for native inputs so clicking the label focuses them; omitted for the radio group. */
    controlId?: string;
    hint?: string;
    errorMessage?: string;
    /** The control must reference `labelId` via `aria-labelledby`. */
    children: React.ReactElement;
}

/** Required Field whose label carries an info popover (Field's own label slot is a plain Label). */
const InfoField: React.FunctionComponent<InfoFieldProps> = ({
    testId,
    className,
    label,
    info,
    labelId,
    controlId,
    hint,
    errorMessage,
    children,
}: InfoFieldProps) => (
    <div className={className}>
        <InfoLabel
            infoButton={{ ...testIdProps(`${testId}-info`) }}
            data-testid={`${testId}-label`}
            id={labelId}
            htmlFor={controlId}
            required
            info={info}
        >
            {label}
        </InfoLabel>
        <Field
            data-testid={`${testId}-field`}
            required
            hint={hint}
            validationState={errorMessage ? 'error' : 'none'}
            validationMessage={errorMessage}
        >
            {children}
        </Field>
    </div>
);

/** Data Explorer `CostEstimateText` numbers and wording, rendered with Fluent v9 primitives. */
const CostEstimateText: React.FunctionComponent<{ t: CoreTranslate; estimate: CostEstimate }> = ({ t, estimate }) => {
    const disclaimer = t('throughput.costDisclaimer');
    const regions = `${estimate.numberOfRegions} ${
        estimate.numberOfRegions === 1 ? t('throughput.region') : t('throughput.regions')
    }`;
    const sign = estimate.currencySign;
    const label = estimate.isAutoscale ? t('throughput.estimatedMonthlyCost') : t('throughput.estimatedCost');
    return (
        <Text data-testid="throughput-field-text" size={200} as="p" block>
            <InfoLabel
                infoButton={{ ...testIdProps(`throughput-field-info-label-2-info`) }}
                data-testid="throughput-field-info-label-2"
                size="small"
                weight="regular"
                info={disclaimer}
            >
                {label} ({estimate.currency})
            </InfoLabel>
            :{' '}
            {estimate.isAutoscale ? (
                <>
                    <b>
                        {sign + estimate.monthlyMin} - {sign + estimate.monthly}{' '}
                    </b>
                    ({regions}, {estimate.minRequestUnits} - {estimate.requestUnits} RU/s, {sign + estimate.pricePerRu}
                    /RU)
                </>
            ) : (
                <>
                    <b>
                        {sign + estimate.hourly} {t('throughput.hourly')} / {sign + estimate.daily}{' '}
                        {t('throughput.daily')} / {sign + estimate.monthly} {t('throughput.monthly')}{' '}
                    </b>
                    ({regions}, {estimate.requestUnits}RU/s, {sign + estimate.pricePerRu}/RU)
                </>
            )}
        </Text>
    );
};

const CapacityCalculatorNote: React.FunctionComponent<{ t: CoreTranslate; className: string }> = ({ t, className }) => (
    <Text data-testid="throughput-field-text-2" size={200} className={className}>
        {t('throughput.capacityCalculatorPrefix')}{' '}
        <Link
            data-testid="throughput-field-link"
            inline
            target="_blank"
            rel="noopener noreferrer"
            href={Links.capacityCalculator}
        >
            {t('throughput.capacityCalculator')}
        </Link>
        .
    </Text>
);

/** Controlled Fluent v9 throughput picker with the same behaviour as the v8 `LegacyThroughputField`. */
export const LegacyThroughputField: React.FunctionComponent<LegacyThroughputFieldProps> = ({
    t,
    resourceLabel,
    mode,
    value,
    isSharded,
    costEstimate,
    requiresCostAcknowledgement,
    isCostAcknowledged,
    costAcknowledgementText,
    errorMessage,
    showFreeTierExceedThroughputTooltip,
    onModeChange,
    onValueChange,
    onCostAcknowledgedChange,
    styles,
}: LegacyThroughputFieldProps) => {
    const classes = useSlotClassNames('throughputField', useStyles(), styles);
    const isAutoscale = mode === 'autoscale';
    const headerText = isAutoscale
        ? t('throughput.autoscaleHeader', { resource: resourceLabel })
        : t('throughput.manualHeader', {
              resource: resourceLabel,
              min: ManualThroughput.min.toLocaleString(),
              max: isSharded ? t('throughput.unlimited') : '10000',
          });
    const autoscaleTooltip = t('throughput.autoscaleTooltip', { collectionName: resourceLabel.toLocaleLowerCase() });
    const inputValue = Number.isFinite(value) ? value.toString() : '';
    const headerId = useId('throughput-header');
    const maxRuLabelId = useId('throughput-max-ru');
    const manualRuLabelId = useId('throughput-manual-ru');
    const manualRuInputId = useId('throughput-manual-ru-input');
    const freeTierHint =
        showFreeTierExceedThroughputTooltip && value > FreeTierLimits.RU
            ? t('throughput.freeTierExceeded', { freeTierRu: FreeTierLimits.RU })
            : undefined;
    const onInput = (input: string): void => onValueChange(parseInt(input, 10));

    return (
        <div data-testid="throughput-field-div-2" className={classes.root}>
            <InfoField
                testId="throughput-mode"
                className={classes.infoField}
                label={headerText}
                info={t('throughput.ruTooltip')}
                labelId={headerId}
            >
                <RadioGroup
                    data-testid="throughput-mode"
                    aria-labelledby={headerId}
                    layout="horizontal"
                    value={mode}
                    onChange={(_event, data) => onModeChange(data.value === 'autoscale' ? 'autoscale' : 'manual')}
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
            </InfoField>

            {isAutoscale && (
                <div className={classes.section}>
                    <Text data-testid="throughput-field-secondary-text" size={200} className={classes.secondaryText}>
                        {t('throughput.autoscaleDescription')}
                    </Text>
                    <div className={classes.autoscaleRow}>
                        <div className={classes.minimumRu}>
                            <InfoLabel
                                infoButton={{ ...testIdProps(`throughput-field-info-label-3-info`) }}
                                data-testid="throughput-field-info-label-3"
                                info={t('throughput.minimumRuTooltip')}
                            >
                                {t('throughput.minimumRu')}
                            </InfoLabel>
                            <Text data-testid="throughput-field-minimum-ru-value" className={classes.minimumRuValue}>
                                {Number.isFinite(value) ? Math.round(value / 10).toString() : ''}
                            </Text>
                        </div>
                        <Text data-testid="throughput-field-multiplier" size={200} className={classes.multiplier}>
                            x 10 =
                        </Text>
                        <InfoField
                            testId="autoscale-ru-value-field"
                            className={classes.infoField}
                            label={t('throughput.maximumRu')}
                            info={autoscaleTooltip}
                            labelId={maxRuLabelId}
                            controlId="autoscaleRUValueField"
                            errorMessage={errorMessage}
                        >
                            <Input
                                input={{ ...testIdProps('autoscale-ru-value-field') }}
                                id="autoscaleRUValueField"
                                aria-labelledby={maxRuLabelId}
                                data-test="autoscaleRUInput"
                                className={classes.autoscaleInput}
                                type="number"
                                step={AutoPilot.incrementStep}
                                min={AutoPilot.throughput1K}
                                max={isSharded ? Number.MAX_SAFE_INTEGER.toString() : '10000'}
                                value={inputValue}
                                onChange={(_event, data) => onInput(data.value)}
                            />
                        </InfoField>
                    </div>
                    {costEstimate && <CostEstimateText t={t} estimate={costEstimate} />}
                    <CapacityCalculatorNote t={t} className={classes.secondaryText} />
                </div>
            )}

            {!isAutoscale && (
                <div className={classes.section}>
                    <CapacityCalculatorNote t={t} className={classes.secondaryText} />
                    <InfoField
                        testId="manual-ru-value-field"
                        className={classes.infoField}
                        label={t('throughput.requiredRu', { resource: resourceLabel })}
                        info={autoscaleTooltip}
                        labelId={manualRuLabelId}
                        controlId={manualRuInputId}
                        hint={freeTierHint}
                        errorMessage={errorMessage}
                    >
                        <Input
                            input={{ ...testIdProps('manual-ru-value-field') }}
                            id={manualRuInputId}
                            aria-labelledby={manualRuLabelId}
                            className={classes.manualInput}
                            type="number"
                            step={ManualThroughput.step}
                            min={ManualThroughput.min}
                            max={Infinity}
                            value={inputValue}
                            onChange={(_event, data) => onInput(data.value)}
                        />
                    </InfoField>
                    {costEstimate && <CostEstimateText t={t} estimate={costEstimate} />}
                </div>
            )}

            {requiresCostAcknowledgement && value > CollectionCreation.DefaultCollectionRUs100K && (
                <Checkbox
                    input={{ ...testIdProps('throughput-cost-acknowledgement') }}
                    checked={isCostAcknowledged}
                    label={costAcknowledgementText}
                    onChange={(_event, data) => onCostAcknowledgedChange(data.checked === true)}
                />
            )}
        </div>
    );
};

/** @deprecated Renamed to {@link LegacyThroughputField} (the classic Data Explorer field); this alias keeps working. */
export const ThroughputField = LegacyThroughputField;
/** @deprecated Use {@link LegacyThroughputFieldProps}. */
export type ThroughputFieldProps = LegacyThroughputFieldProps;
