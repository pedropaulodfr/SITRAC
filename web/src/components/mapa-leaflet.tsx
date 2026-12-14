/**
 * O mapa em si (Leaflet + imagens do OpenStreetMap). Fica num arquivo à parte, carregado só quando alguém abre uma CTR
 * (`mapa.tsx` faz o `lazy`), para não pesar nas telas que não têm mapa.
 *
 * Detalhes que importam:
 *  - o pino é um elemento CSS (sem imagem), então não depende de arquivos que a CSP ou o bundler poderiam perder;
 *  - no celular o mapa não captura o arrastar com um dedo: senão a pessoa fica "presa" no mapa ao rolar a tela.
 *    Ela aproxima com os botões ou com o gesto de pinça;
 *  - a roda do mouse não aproxima o mapa (seria um susto ao rolar a página);
 *  - a atribuição ao OpenStreetMap é obrigatória pela licença: o texto fica no canto do mapa e o link para a licença
 *    logo abaixo (`mapa.tsx`), onde tem o tamanho de toque de 44 px (um link de 19 px de altura dentro do mapa seria difícil de tocar).
 */
import type { LocalizacaoDTO } from '@shared/contracts';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';

export const ZOOM: Record<LocalizacaoDTO['precisao'], number> = { endereco: 17, rua: 16, bairro: 14, cidade: 12 };
/** Raio do círculo que mostra "o endereço está por aqui" quando só se achou a rua, o bairro ou a cidade. */
const RAIO_M: Record<LocalizacaoDTO['precisao'], number> = { endereco: 0, rua: 150, bairro: 700, cidade: 4000 };
const MARCA = '#0f766e';

export default function MapaLeaflet({ lat, lon, precisao }: LocalizacaoDTO) {
  const quadro = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = quadro.current;
    if (!el) return;
    const toque = window.matchMedia('(pointer: coarse)').matches;
    const mapa = L.map(el, {
      center: [lat, lon],
      zoom: ZOOM[precisao],
      scrollWheelZoom: false,
      dragging: !toque,
      zoomControl: false,
      attributionControl: false,
    });
    L.control.zoom({ zoomInTitle: 'Aproximar o mapa', zoomOutTitle: 'Afastar o mapa' }).addTo(mapa);
    L.control
      .attribution({ prefix: false })
      .addAttribution('© OpenStreetMap')
      .addTo(mapa);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(mapa);

    const raio = RAIO_M[precisao];
    if (raio > 0) L.circle([lat, lon], { radius: raio, color: MARCA, weight: 2, fillColor: MARCA, fillOpacity: 0.12, interactive: false }).addTo(mapa);
    L.marker([lat, lon], {
      keyboard: false,
      interactive: false,
      icon: L.divIcon({ className: 'mapa__pino', html: '<span></span>', iconSize: [28, 28], iconAnchor: [14, 34] }),
    }).addTo(mapa);

    return () => {
      mapa.remove();
    };
  }, [lat, lon, precisao]);

  return <div ref={quadro} className="mapa__quadro" role="region" aria-label="Mapa com a localização da obra" />;
}
