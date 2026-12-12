export function loadAtlasSprite(key: string): Promise<HTMLImageElement>;
export function loadDrivingPlate(filename: string): Promise<HTMLImageElement>;
export const landscapeSeeds:import('./atlasLandscapeSeed').LandscapeSeed[];
export function loadLandscapeSeed(id:string):Promise<HTMLImageElement>;
export function loadItineraryPlate(id:string):Promise<HTMLImageElement>;
