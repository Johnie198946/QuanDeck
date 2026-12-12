import { Icon } from '../ui/Icon';
import type { PhotoRouteFolio } from './photoRouteFolio';
import { bundledReceiptScene } from './receiptSceneArt';
import { useReceiptRouteScenes } from './useReceiptRouteScenes';
import './photo-route-folio.css';

export function PhotoRouteSpread({ folio, thumbnail = false }: { folio: PhotoRouteFolio; thumbnail?: boolean }) {
  const localScenes = useReceiptRouteScenes(folio.routes, folio.title);
  return <span className="qr-route-folio" aria-label={folio.title}>
    <span className="qr-folio-masthead">
      <span className="qr-folio-heading">
        {folio.subject && <span className="qr-folio-subject"><Icon name="map" size={14}/>{folio.subject}</span>}
        <span className="qr-folio-title">{folio.title}</span>
      </span>
      {thumbnail && <span className="qr-folio-expand" aria-hidden="true"><Icon name="expand" size={15}/></span>}
    </span>
    <span className="qr-folio-routes">
      {folio.routes.map(route => {
        const scene = bundledReceiptScene(route) || localScenes[route.key];
        return <span key={route.key} className="qr-folio-route">
          {scene && <span className="qr-folio-image"><img src={scene} alt="" decoding="async" /></span>}
          <span className="qr-folio-route-heading">
            <span className="qr-folio-letter">{route.key}</span>
            <span>{route.title}</span>
          </span>
          <span className="qr-folio-stops" role="list">
            {route.stops.map((stop, index) => <span key={index} className="qr-folio-stop" role="listitem">
              <span className="qr-folio-stop-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
              <span>{stop}</span>
            </span>)}
          </span>
        </span>;
      })}
    </span>
    {!!folio.optional.length && <span className="qr-folio-optional">
      <span className="qr-folio-optional-label"><Icon name="bookmark" size={13}/>{folio.optionalLabel}</span>
      {folio.optional.map((place, index) => <span key={index}>{place}</span>)}
    </span>}
    {folio.note && <span className="qr-folio-note">{folio.note}</span>}
  </span>;
}
