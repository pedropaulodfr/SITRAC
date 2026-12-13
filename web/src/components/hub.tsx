import type { LucideIcon } from 'lucide-react';
import { Link } from 'react-router';

export interface HubEntry {
  to: string;
  title: string;
  text: string;
  icon: LucideIcon;
}

/** Lista de caminhos com título e uma frase: o "menu" das telas de emitir e de caçambas. */
export function Hub({ items }: { items: HubEntry[] }) {
  return (
    <div className="hub">
      {items.map(({ to, title, text, icon: Icon }) => (
        <Link key={to} to={to} className="hub__item">
          <span className="hub__icon">
            <Icon size={24} aria-hidden="true" />
          </span>
          <span>
            <span className="hub__title">{title}</span>
            <span className="hub__text">{text}</span>
          </span>
        </Link>
      ))}
    </div>
  );
}
