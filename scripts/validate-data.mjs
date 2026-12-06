import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { validateCanonicalData } from '../src/data/schema.js';

const dataRoot = resolve('src/data');
const load = async (name) => JSON.parse(await readFile(resolve(dataRoot, name), 'utf8'));

const validate = async () => {
    const [projectsData, statusesData, milestonesData, intervalsData] = await Promise.all([
        load('projects.json'),
        load('statuses.json'),
        load('milestones.json'),
        load('intervals.json')
    ]);

    const payload = {
        site: projectsData.site,
        chapters: projectsData.chapters || [],
        projects: projectsData.projects || [],
        map: projectsData.map,
        statuses: statusesData.statuses || [],
        milestones: milestonesData.milestones || [],
        intervals: intervalsData.intervals || []
    };

    const result = validateCanonicalData(payload);

    if (!result.success) {
        console.error(`Data validation failed with ${result.errors.length} error(s):`);
        for (const error of result.errors) console.error(`- ${error}`);
        process.exitCode = 1;
        return;
    }

    console.log(
        `Data validation passed: ${payload.chapters.length} chapters, ${payload.projects.length} projects, ` +
        `${payload.statuses.length} statuses, ${payload.intervals.length} intervals, ${payload.milestones.length} milestones.`
    );
};

await validate();
