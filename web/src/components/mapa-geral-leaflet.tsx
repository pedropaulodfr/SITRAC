/**
 * Mapa único com um ponto por obra. Carregado só quando alguém abre "Caçambas no mapa" (`mapa-geral.tsx` faz o `lazy`).
 *
 *  - O ponto é um elemento CSS com o número de CTRs, na cor da situação que mais aparece ali (e o número está escrito, nunca só a cor).
 *  - Contorno tracejado = só se achou a rua, o bairro ou a cidade, não o número (a posição é aproximada).
 *  - O mapa se ajusta para mostrar todos os pontos, mas só enquanto a pessoa não mexeu nele: os pontos chegam aos poucos
 *    (o servidor localiza devagar) e o mapa não pode "pular" no meio de uma olhada.
 *  - Cada ponto é focável pelo teclado (Enter abre os detalhes); a lista abaixo do mapa traz os mesmos pontos em texto.
 */
import type { MapaPontoDTO } from '@shared/contracts';
import { CTR_STATUS, CTR_STATUS_CODES, type CtrStatusCode } from '@shared/status';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';

interface Props {
  pontos: MapaPontoDTO[];
  selecionada: string | null;
  onSelecionar: (chave: string) => void;
  /** Muda quando o filtro muda: o mapa volta a se ajustar aos pontos. */
  ajusteChave: string;
}

export const situacaoDominante = (p: MapaPontoDTO): CtrStatusCode =>
  CTR_STATUS_CODES.reduce((melhor, c) => ((p.porSituacao[c] ?? 0) > (p.porSituacao[melhor] ?? 0) ? c : melhor), CTR_STATUS_CODES[0]);

function iconeDe(p: MapaPontoDTO, selecionado: boolean): L.DivIcon {
  const tom = CTR_STATUS[situacaoDominante(p)].tone;
  const aprox = p.precisao === 'endereco' ? '' : ' mapa-ponto--aprox';
  const marcado = selecionado ? ' mapa-ponto--escolhido' : '';
  const n = p.total > 99 ? '99+' : String(p.total);
  return L.divIcon({ className: 'mapa-ponto-wrap', html: `<span class="mapa-ponto mapa-ponto--${tom}${aprox}${marcado}">${n}</span>`, iconSize: [40, 40], iconAnchor: [20, 20] });
}

export default function MapaGeralLeaflet({ pontos, selecionada, onSelecionar, ajusteChave }: Props) {
  const quadro = useRef<HTMLDivElement>(null);
  const mapa = useRef<L.Map | null>(null);
  const marcadores = useRef(new Map<string, { marker: L.Marker; ponto: MapaPontoDTO; escolhido: boolean }>());
  const mexeu = useRef(false);
  const selecionar = useRef(onSelecionar);
  selecionar.current = onSelecionar;

  useEffect(() => {
    const el = quadro.current;
    if (!el) return;
    const m = L.map(el, { center: [-14.2, -51.9], zoom: 4, scrollWheelZoom: false, zoomControl: false, attributionControl: false });
    L.control.zoom({ zoomInTitle: 'Aproximar o mapa', zoomOutTitle: 'Afastar o mapa' }).addTo(m);
    L.control.attribution({ prefix: false }).addAttribution('© OpenStreetMap').addTo(m);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(m);
    const marcou = () => {
      mexeu.current = true;
    };
    for (const evento of ['mousedown', 'touchstart', 'keydown']) el.addEventListener(evento, marcou, { passive: true });
    mapa.current = m;
    const guardados = marcadores.current;
    return () => {
      for (const evento of ['mousedown', 'touchstart', 'keydown']) el.removeEventListener(evento, marcou);
      m.remove();
      mapa.current = null;
      guardados.clear();
    };
  }, []);

  // Filtro novo: volta a se ajustar aos pontos.
  useEffect(() => {
    mexeu.current = false;
  }, [ajusteChave]);

  useEffect(() => {
    const m = mapa.current;
    if (!m) return;
    const atuais = new Set(pontos.map((p) => p.chave));
    for (const [chave, item] of marcadores.current) {
      if (!atuais.has(chave)) {
        item.marker.remove();
        marcadores.current.delete(chave);
      }
    }
    for (const p of pontos) {
      const escolhido = p.chave === selecionada;
      const existente = marcadores.current.get(p.chave);
      if (existente) {
        if (existente.ponto.total !== p.total || existente.ponto.precisao !== p.precisao || existente.escolhido !== escolhido) {
          existente.marker.setIcon(iconeDe(p, escolhido));
          existente.marker.setZIndexOffset(escolhido ? 1000 : 0);
          marcadores.current.set(p.chave, { marker: existente.marker, ponto: p, escolhido });
        }
        continue;
      }
      const marker = L.marker([p.lat, p.lon], { icon: iconeDe(p, escolhido), keyboard: true, title: `${p.titulo}: ${p.total} CTR${p.total === 1 ? '' : 's'}`, alt: p.titulo, riseOnHover: true });
      marker.on('click', () => selecionar.current(p.chave));
      marker.addTo(m);
      marcadores.current.set(p.chave, { marker, ponto: p, escolhido });
    }
    if (!mexeu.current && pontos.length > 0) {
      const limites = L.latLngBounds(pontos.map((p) => [p.lat, p.lon] as [number, number]));
      m.fitBounds(limites, { padding: [40, 40], maxZoom: 16, animate: false });
    }
  }, [pontos, selecionada]);

  // Escolher na lista leva o mapa até o ponto.
  useEffect(() => {
    if (!selecionada) return;
    const item = marcadores.current.get(selecionada);
    if (item && mapa.current) {
      mapa.current.panTo(item.marker.getLatLng(), { animate: true });
      mexeu.current = true;
    }
  }, [selecionada]);

  return <div ref={quadro} className="mapa__quadro mapa__quadro--grande" role="region" aria-label="Mapa com a localização das obras" />;
}
