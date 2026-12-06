import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { z } from 'zod';
import {
    intervalsFileSchema,
    milestonesFileSchema,
    projectsFileSchema,
    statusesFileSchema
} from '../src/data/schema.js';

const outDir = resolve('src/data/schemas');
await mkdir(outDir, { recursive: true });

const targets = [
    ['projects.schema.json', projectsFileSchema],
    ['statuses.schema.json', statusesFileSchema],
    ['milestones.schema.json', milestonesFileSchema],
    ['intervals.schema.json', intervalsFileSchema]
];

for (const [filename, schema] of targets) {
    const jsonSchema = z.toJSONSchema(schema, { unrepresentable: 'any' });
    await writeFile(
        resolve(outDir, filename),
        `${JSON.stringify(jsonSchema, null, 2)}\n`,
        'utf8'
    );
}

console.log(`Generated ${targets.length} JSON schemas in src/data/schemas/.`);
