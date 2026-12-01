import { providerMapUrl, type ReadingPlace } from './readingPlace';

export function PlaceMapLinks({place}:{place:ReadingPlace}) {
  return <div className="qr-place-map-links">
    <a href={providerMapUrl('amap',place)} target="_blank" rel="noreferrer">高德地图</a>
    <a href={providerMapUrl('google',place)} target="_blank" rel="noreferrer">Google 地图</a>
  </div>;
}
