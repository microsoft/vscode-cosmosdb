/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    type CassandraClusterKey,
    type CassandraColumn,
    type CqlSchemaError,
    type CqlSchemaErrorKey,
    type CqlSchemaParseResult,
} from './types.js';

type TokenKind = 'word' | 'quoted' | 'number' | 'punct' | 'other';

interface Token {
    kind: TokenKind;
    /** Raw text as typed. */
    text: string;
    /** Identifier value: lower case for `word`, unescaped for `quoted`. */
    value: string;
    offset: number;
}

interface NameRef {
    name: string;
    offset: number;
    length: number;
}

class SchemaSyntaxError extends Error {
    readonly error: CqlSchemaError;
    constructor(error: CqlSchemaError) {
        super(error.key);
        this.error = error;
    }
}

const fail = (key: CqlSchemaErrorKey, offset: number, length: number, values?: CqlSchemaError['values']): never => {
    throw new SchemaSyntaxError({ key, offset, length, values });
};

const PUNCTUATION = '(),<>;';

const tokenize = (text: string): Token[] => {
    const tokens: Token[] = [];
    let index = 0;
    while (index < text.length) {
        const char = text[index];
        if (/\s/.test(char)) {
            index++;
        } else if (text.startsWith('--', index) || text.startsWith('//', index)) {
            const end = text.indexOf('\n', index);
            index = end < 0 ? text.length : end + 1;
        } else if (text.startsWith('/*', index)) {
            const end = text.indexOf('*/', index + 2);
            if (end < 0) {
                fail('schema.unterminatedComment', index, text.length - index);
            }
            index = end + 2;
        } else if (char === '"') {
            let end = index + 1;
            let value = '';
            for (;;) {
                if (end >= text.length) {
                    fail('schema.unterminatedQuotedIdentifier', index, text.length - index);
                }
                if (text[end] === '"') {
                    if (text[end + 1] === '"') {
                        value += '"';
                        end += 2;
                        continue;
                    }
                    break;
                }
                value += text[end++];
            }
            tokens.push({ kind: 'quoted', text: text.slice(index, end + 1), value, offset: index });
            index = end + 1;
        } else if (/[A-Za-z_]/.test(char)) {
            const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(index))![0];
            tokens.push({ kind: 'word', text: match, value: match.toLowerCase(), offset: index });
            index += match.length;
        } else if (/[0-9]/.test(char)) {
            const match = /^[0-9]+/.exec(text.slice(index))![0];
            tokens.push({ kind: 'number', text: match, value: match, offset: index });
            index += match.length;
        } else {
            tokens.push({
                kind: PUNCTUATION.includes(char) ? 'punct' : 'other',
                text: char,
                value: char,
                offset: index,
            });
            index++;
        }
    }
    return tokens;
};

class Parser {
    private position = 0;

    constructor(
        private readonly tokens: Token[],
        private readonly textLength: number,
    ) {}

    peek(ahead = 0): Token | undefined {
        return this.tokens[this.position + ahead];
    }

    next(): Token | undefined {
        return this.tokens[this.position++];
    }

    isWord(word: string, ahead = 0): boolean {
        const token = this.peek(ahead);
        return token?.kind === 'word' && token.value === word;
    }

    isPunct(punctuation: string): boolean {
        const token = this.peek();
        return token?.kind === 'punct' && token.text === punctuation;
    }

    unexpected(expected: string): never {
        const token = this.peek();
        return token
            ? fail('schema.unexpectedToken', token.offset, token.text.length, { token: token.text, expected })
            : fail('schema.unexpectedEnd', this.textLength, 0, { expected });
    }

    expectPunct(punctuation: string): Token {
        if (!this.isPunct(punctuation)) {
            this.unexpected(`"${punctuation}"`);
        }
        return this.next()!;
    }

    expectWord(word: string): Token {
        if (!this.isWord(word)) {
            this.unexpected(word.toUpperCase());
        }
        return this.next()!;
    }

    name(): NameRef {
        const token = this.peek();
        if (token?.kind !== 'word' && token?.kind !== 'quoted') {
            return this.unexpected('a column name');
        }
        this.next();
        return { name: token.value, offset: token.offset, length: token.text.length };
    }

    /** `int`, `map<text, int>`, `frozen<"Address">`, `vector<float, 3>`; returned without spaces. */
    type(): string {
        const token = this.peek();
        if (token?.kind !== 'word' && token?.kind !== 'quoted') {
            return this.unexpected('a column type');
        }
        this.next();
        if (!this.isPunct('<')) {
            return token.text;
        }
        this.next();
        const args: string[] = [];
        for (;;) {
            const argument = this.peek();
            if (argument?.kind === 'number') {
                this.next();
                args.push(argument.text);
            } else {
                args.push(this.type());
            }
            if (this.isPunct(',')) {
                this.next();
                continue;
            }
            this.expectPunct('>');
            return `${token.text}<${args.join(',')}>`;
        }
    }
}

interface PrimaryKeyDefinition {
    partitionKeys: NameRef[];
    clusteringKeys: NameRef[];
    offset: number;
    length: number;
}

const parseWithClause = (parser: Parser, clusteringOrder: Array<NameRef & { desc: boolean }>): void => {
    const withToken = parser.expectWord('with');
    if (!parser.isWord('clustering')) {
        const option = parser.peek();
        fail('schema.tableOptionsNotSupported', option?.offset ?? withToken.offset, option?.text.length ?? 4, {
            option: option?.text ?? withToken.text,
        });
    }
    parser.next();
    parser.expectWord('order');
    parser.expectWord('by');
    parser.expectPunct('(');
    for (;;) {
        const ref = parser.name();
        let desc = false;
        if (parser.isWord('asc') || parser.isWord('desc')) {
            desc = parser.next()!.value === 'desc';
        }
        clusteringOrder.push({ ...ref, desc });
        if (parser.isPunct(',')) {
            parser.next();
            continue;
        }
        parser.expectPunct(')');
        break;
    }
    if (parser.isWord('and')) {
        const option = parser.peek(1) ?? parser.peek()!;
        fail('schema.tableOptionsNotSupported', option.offset, option.text.length, { option: option.text });
    }
};

/**
 * Parses the column definitions of `CREATE TABLE ks.t <text>` (what Data Explorer's Add Table textarea holds) into the
 * ARM table schema. Only used on the ARM path: the proxy path sends the text as typed. Supports column definitions
 * with optional inline `PRIMARY KEY`, a table-level `PRIMARY KEY ((pk1, pk2), ck1, ...)`, `WITH CLUSTERING ORDER BY`,
 * quoted names, parameterised types and comments. Anything ARM cannot represent (static columns, other table options,
 * more statements) is reported as an error.
 */
export const parseCqlTableSchema = (text: string): CqlSchemaParseResult => {
    const columns: Array<CassandraColumn & { ref: NameRef; isStatic: boolean }> = [];
    const primaryKeys: PrimaryKeyDefinition[] = [];
    const clusteringOrder: Array<NameRef & { desc: boolean }> = [];
    try {
        const parser = new Parser(tokenize(text), text.length);
        parser.expectPunct('(');
        for (;;) {
            if (parser.isWord('primary') && parser.isWord('key', 1)) {
                const start = parser.next()!;
                parser.next();
                parser.expectPunct('(');
                const partitionKeys: NameRef[] = [];
                if (parser.isPunct('(')) {
                    parser.next();
                    for (;;) {
                        partitionKeys.push(parser.name());
                        if (parser.isPunct(',')) {
                            parser.next();
                            continue;
                        }
                        parser.expectPunct(')');
                        break;
                    }
                } else {
                    partitionKeys.push(parser.name());
                }
                const clusteringKeys: NameRef[] = [];
                while (parser.isPunct(',')) {
                    parser.next();
                    clusteringKeys.push(parser.name());
                }
                const end = parser.expectPunct(')');
                primaryKeys.push({
                    partitionKeys,
                    clusteringKeys,
                    offset: start.offset,
                    length: end.offset + 1 - start.offset,
                });
            } else {
                const ref = parser.name();
                const type = parser.type();
                let isStatic = false;
                if (parser.isWord('static')) {
                    parser.next();
                    isStatic = true;
                }
                if (parser.isWord('primary')) {
                    const start = parser.next()!;
                    const end = parser.expectWord('key');
                    primaryKeys.push({
                        partitionKeys: [ref],
                        clusteringKeys: [],
                        offset: start.offset,
                        length: end.offset + end.text.length - start.offset,
                    });
                }
                columns.push({ name: ref.name, type, ref, isStatic });
            }
            if (parser.isPunct(',')) {
                parser.next();
                continue;
            }
            parser.expectPunct(')');
            break;
        }
        if (parser.isWord('with')) {
            parseWithClause(parser, clusteringOrder);
        }
        if (parser.isPunct(';')) {
            parser.next();
        }
        if (parser.peek()) {
            parser.unexpected('the end of the table schema');
        }
    } catch (error) {
        if (error instanceof SchemaSyntaxError) {
            return { errors: [error.error] };
        }
        throw error;
    }
    return validate(text, columns, primaryKeys, clusteringOrder);
};

const validate = (
    text: string,
    columns: Array<CassandraColumn & { ref: NameRef; isStatic: boolean }>,
    primaryKeys: PrimaryKeyDefinition[],
    clusteringOrder: Array<NameRef & { desc: boolean }>,
): CqlSchemaParseResult => {
    const errors: CqlSchemaError[] = [];
    const declared = new Set<string>();
    for (const column of columns) {
        if (declared.has(column.name)) {
            errors.push({ key: 'schema.duplicateColumn', values: { name: column.name }, ...location(column.ref) });
        }
        declared.add(column.name);
        if (column.isStatic) {
            errors.push({ key: 'schema.staticNotSupported', values: { name: column.name }, ...location(column.ref) });
        }
    }
    if (primaryKeys.length === 0) {
        errors.push({ key: 'schema.missingPrimaryKey', offset: 0, length: text.length });
        return { errors };
    }
    if (primaryKeys.length > 1) {
        errors.push({
            key: 'schema.multiplePrimaryKeys',
            offset: primaryKeys[1].offset,
            length: primaryKeys[1].length,
        });
        return { errors };
    }
    const { partitionKeys, clusteringKeys } = primaryKeys[0];
    const seen = new Set<string>();
    for (const key of [...partitionKeys, ...clusteringKeys]) {
        if (!declared.has(key.name)) {
            errors.push({ key: 'schema.undeclaredKeyColumn', values: { name: key.name }, ...location(key) });
        }
        if (seen.has(key.name)) {
            errors.push({ key: 'schema.duplicateKeyColumn', values: { name: key.name }, ...location(key) });
        }
        seen.add(key.name);
    }
    const clusteringNames = clusteringKeys.map((key) => key.name);
    const descending = new Set<string>();
    let previousIndex = -1;
    for (const entry of clusteringOrder) {
        const index = clusteringNames.indexOf(entry.name);
        if (index < 0) {
            errors.push({
                key: 'schema.clusteringOrderNotClusteringColumn',
                values: { name: entry.name },
                ...location(entry),
            });
            continue;
        }
        if (index <= previousIndex) {
            errors.push({ key: 'schema.clusteringOrderOutOfOrder', ...location(entry) });
        }
        previousIndex = index;
        if (entry.desc) {
            descending.add(entry.name);
        }
    }
    if (errors.length > 0) {
        return { errors };
    }
    const clusterKeys: CassandraClusterKey[] = clusteringNames.map((name) => ({
        name,
        orderBy: descending.has(name) ? 'Desc' : 'Asc',
    }));
    return {
        schema: {
            columns: columns.map(({ name, type }) => ({ name, type })),
            partitionKeys: partitionKeys.map((key) => key.name),
            clusterKeys,
        },
        errors: [],
    };
};

const location = (ref: NameRef): { offset: number; length: number } => ({ offset: ref.offset, length: ref.length });
