import type { ReactElement } from 'react';
import type { Transaction } from '../../domain/types';
import {
  IconArrowDown, IconArrowUp, IconBag, IconBasket, IconBolt, IconBook, IconBriefcase, IconCar, IconCard, IconFilm, IconFood, IconFuel, IconGift,
  IconHeart, IconHouse, IconLoan, IconPercent, IconPlane, IconRepeat, IconScale, IconSwap, IconUndo, IconUsers,
} from '../icons';

interface Look { icon: () => ReactElement; color: string }

/** One look (icon + tint) per seeded category, so rows are recognisable at a glance. Unknown/custom categories get a neutral look. */
const BY_CATEGORY: Record<string, Look> = {
  'cat-food': { icon: IconFood, color: '#e8742f' },
  'cat-groceries': { icon: IconBasket, color: '#2f9e5b' },
  'cat-transport': { icon: IconCar, color: '#3b6fe0' },
  'cat-fuel': { icon: IconFuel, color: '#d4572b' },
  'cat-rent': { icon: IconHouse, color: '#7b5cd6' },
  'cat-utilities': { icon: IconBolt, color: '#d9a20b' },
  'cat-shopping': { icon: IconBag, color: '#d6489a' },
  'cat-healthcare': { icon: IconHeart, color: '#d93f55' },
  'cat-education': { icon: IconBook, color: '#2a8fb8' },
  'cat-entertainment': { icon: IconFilm, color: '#9a4fd6' },
  'cat-subscriptions': { icon: IconRepeat, color: '#5b6fd6' },
  'cat-travel': { icon: IconPlane, color: '#14a3a3' },
  'cat-emi-payments': { icon: IconLoan, color: '#4a6fa5' },
  'cat-misc': { icon: IconGift, color: '#7a8699' },
  'cat-salary': { icon: IconBriefcase, color: '#0a8a5b' },
  'cat-interest': { icon: IconPercent, color: '#0e9f8e' },
  'cat-other-income': { icon: IconArrowDown, color: '#0a8a5b' },
};
const BY_TYPE: Partial<Record<Transaction['type'], Look>> = {
  transfer: { icon: IconSwap, color: '#4a6fa5' },
  refund: { icon: IconUndo, color: '#0e9f8e' },
  adjustment: { icon: IconScale, color: '#7a8699' },
  lend: { icon: IconUsers, color: '#c2762b' },
  lend_return: { icon: IconUsers, color: '#0a8a5b' },
};

export function lookFor(t: Pick<Transaction, 'type' | 'categoryId' | 'tags'>): Look {
  if (t.type === 'transfer' && t.tags.includes('card-bill')) return { icon: IconCard, color: '#1a8a7a' };
  const byType = BY_TYPE[t.type];
  if (byType) return byType;
  return (t.categoryId && BY_CATEGORY[t.categoryId]) || { icon: t.type === 'income' ? IconArrowDown : IconArrowUp, color: t.type === 'income' ? '#0a8a5b' : '#64748b' };
}

export function CatIcon({ txn, size }: { txn: Pick<Transaction, 'type' | 'categoryId' | 'tags'>; size?: 'sm' | 'lg' }) {
  const { icon: I, color } = lookFor(txn);
  return <span className={`cat-ico${size ? ` ${size}` : ''}`} style={{ ['--c' as string]: color }} aria-hidden="true"><I /></span>;
}

/** Same look, for places that have only an icon component (accounts, tiles). */
export function IconTile({ icon: I, color, size }: { icon: () => ReactElement; color: string; size?: 'sm' | 'lg' }) {
  return <span className={`cat-ico${size ? ` ${size}` : ''}`} style={{ ['--c' as string]: color }} aria-hidden="true"><I /></span>;
}
