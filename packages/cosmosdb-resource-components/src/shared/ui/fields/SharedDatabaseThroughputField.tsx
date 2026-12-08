/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Checkbox, Field, Input, makeStyles, Radio, RadioGroup, tokens } from '@fluentui/react-components';
import * as React from 'react';
import { AutoPilot, getThroughputValue, ManualThroughput, type CoreTranslate } from '../../core/index.js';
import { testIdProps } from '../shared/testIds.js';
import { type SharedDatabaseThroughputOptions } from './sharedDatabaseThroughput.js';

const useStyles = makeStyles({
    root: { display: 'flex', flexDirection: 'column', rowGap: tokens.spacingVerticalS },
});

interface SharedDatabaseThroughputFieldProps {
    t: CoreTranslate;
    options: SharedDatabaseThroughputOptions;
    isExecuting: boolean;
    /** Checkbox label when `options.label` is omitted: the entry's English shared-throughput label. */
    defaultLabel: string;
}

/**
 * Shared (database / keyspace level) throughput controls for the entries' New Database / New Keyspace forms.
 * Presentational only: account capability discovery, validation and mutations stay with the hook or the host.
 */
export const SharedDatabaseThroughputField: React.FunctionComponent<SharedDatabaseThroughputFieldProps> = ({
    t,
    options,
    isExecuting,
    defaultLabel,
}: SharedDatabaseThroughputFieldProps) => {
    const classes = useStyles();
    const { value, onChange, errorMessage, minRu, maxRu, autoscaleAvailable = true } = options;
    const disabled = isExecuting || options.disabled;
    const mode = value?.mode ?? 'manual';
    const numericValue = value ? getThroughputValue(value) : undefined;
    const setMode = (nextMode: 'manual' | 'autoscale'): void => {
        onChange(
            nextMode === 'manual'
                ? { mode: 'manual', throughput: minRu ?? ManualThroughput.min }
                : { mode: 'autoscale', maxThroughput: minRu ?? AutoPilot.throughput1K },
        );
    };

    return (
        <div data-testid="shared-database-throughput-field-div" className={classes.root}>
            <Checkbox
                input={{ ...testIdProps('provision-shared-throughput') }}
                label={options.label ?? defaultLabel}
                checked={value !== undefined}
                disabled={disabled}
                onChange={(_event, data) => (data.checked === true ? setMode('manual') : onChange(undefined))}
            />
            {value !== undefined && (
                <>
                    <Field data-testid={`shared-throughput-mode-field`} label={t('setup.throughputLabel')}>
                        <RadioGroup
                            data-testid="shared-throughput-mode"
                            layout="horizontal"
                            value={mode}
                            disabled={disabled}
                            onChange={(_event, data) => {
                                if (data.value === 'manual' || (data.value === 'autoscale' && autoscaleAvailable)) {
                                    setMode(data.value);
                                }
                            }}
                        >
                            <Radio
                                input={{ ...testIdProps('shared-throughput-manual') }}
                                value="manual"
                                label={t('throughput.manual')}
                            />
                            <Radio
                                input={{ ...testIdProps('shared-throughput-autoscale') }}
                                value="autoscale"
                                label={t('throughput.autoscale')}
                                disabled={disabled || !autoscaleAvailable}
                            />
                        </RadioGroup>
                    </Field>
                    <Field
                        data-testid={`shared-throughput-value-field`}
                        label={t(mode === 'autoscale' ? 'throughput.maximumRu' : 'setup.requiredRu')}
                        hint={t('setup.sharedThroughputNote')}
                        validationState={errorMessage ? 'error' : 'none'}
                        validationMessage={errorMessage}
                    >
                        <Input
                            input={{ ...testIdProps('shared-throughput-value') }}
                            type="number"
                            value={Number.isFinite(numericValue) ? String(numericValue) : ''}
                            disabled={disabled}
                            min={minRu ?? (mode === 'autoscale' ? AutoPilot.throughput1K : ManualThroughput.min)}
                            max={maxRu}
                            step={mode === 'autoscale' ? AutoPilot.incrementStep : ManualThroughput.step}
                            onChange={(_event, data) => {
                                const next = data.value.trim() === '' ? Number.NaN : Number(data.value);
                                onChange(
                                    mode === 'autoscale' ? { mode, maxThroughput: next } : { mode, throughput: next },
                                );
                            }}
                        />
                    </Field>
                </>
            )}
            {value === undefined && errorMessage && (
                <Field
                    data-testid="shared-database-throughput-field-field-3"
                    validationState="error"
                    validationMessage={errorMessage}
                />
            )}
        </div>
    );
};
