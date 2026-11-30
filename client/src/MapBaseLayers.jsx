import { LayersControl, TileLayer } from 'react-leaflet'
import { MAP_MAX_ZOOM, SATELLITE_URL, STREET_URL } from './mapConfig'

export default function MapBaseLayers() {
  return (
    <LayersControl position="topright">
      <LayersControl.BaseLayer checked name="Satellite">
        <TileLayer
          url={SATELLITE_URL}
          maxZoom={MAP_MAX_ZOOM}
          maxNativeZoom={MAP_MAX_ZOOM}
          attribution="Imagery &copy; Esri, Maxar, Earthstar Geographics, and the GIS User Community"
        />
      </LayersControl.BaseLayer>
      <LayersControl.BaseLayer name="Street">
        <TileLayer
          url={STREET_URL}
          maxZoom={MAP_MAX_ZOOM}
          maxNativeZoom={MAP_MAX_ZOOM}
          attribution="&copy; OpenStreetMap contributors"
        />
      </LayersControl.BaseLayer>
    </LayersControl>
  )
}
