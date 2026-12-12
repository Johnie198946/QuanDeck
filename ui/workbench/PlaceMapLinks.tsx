import { providerMapUrl, type ReadingPlace } from '../../src/data/maps/readingPlace';

export function PlaceMapLinks({place}:{place:ReadingPlace}) {
  return <div className="qr-place-map-links">
    <a href={providerMapUrl('google',place)} target="_blank" rel="noreferrer">Google 地图</a>
  </div>;
}
