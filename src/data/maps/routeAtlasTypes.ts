import type { OutputAttachment } from '../types';

export interface AtlasNode {
  located?: boolean;
  stopId: string;
  portraitOf?:string;
  x: number;
  y: number;
  motif: string;
  feature?: string;
  activity?: string;
  illustration: 'landmark' | 'described' | 'category';
  details: string[];
  artBox: { x: number; y: number; width: number; height: number };
}

export interface AtlasArtwork {
  version: 1;
  key: string;
  noteId: string;
  file: OutputAttachment;
  width: number;
  height: number;
  nodes: AtlasNode[];
  diagram?: {
    file: OutputAttachment;
    width: number;
    height: number;
    stops: {id: string; x: number; y: number}[];
  };
  registeredPlate?: string;
  geography?: AtlasGeography;
}
export interface AtlasGeography {
  version: 3;
  viewport: {west:number;north:number;sizeX:number;sizeY:number;angle?:number};
  tracks: {leg:number;option:number;points:[number,number][];source:'osrm'|'osm-transit'|'mlit'|'schematic';
    publicService?:{name:string;relation:number;version:number;boarding:string;alighting:string}}[];
  terrain: 'complete'|'partial'|'unavailable';
  illustration: 'painted'|'generated'|'failed';
  sceneFailures?: number;
  terrainScenes?: number;
  model?: 'enabled'|'disabled';
  landscapeSeed?:string;
  landscapeCoverage?:number;
  recipe?: {style:string;parameters:Record<string,unknown>;prompt:string};
  credit?: string;
}

export function atlasFileIds(artwork: AtlasArtwork): string[] {
  return artwork.diagram ? [artwork.file.id, artwork.diagram.file.id] : [artwork.file.id];
}
