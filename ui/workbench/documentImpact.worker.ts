import {runImpactJob,type ImpactJob} from '../../src/data/projections/impactAnalysis';

self.onmessage=({data}:MessageEvent<ImpactJob>)=>self.postMessage(runImpactJob(data));
