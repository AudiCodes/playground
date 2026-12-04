import {cronJobs} from 'convex/server';
import {internal} from './_generated/api';

const crons = cronJobs();
crons.hourly('sweep unclaimed uploads', {minuteUTC: 0}, internal.lib.sweepUploads, {});
export default crons;
