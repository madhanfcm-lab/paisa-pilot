import type { ReactNode } from 'react';

const base = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const mk = (d: ReactNode) =>
  function Icon() {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true" {...base}>
        {d}
      </svg>
    );
  };

export const IconHome = mk(<path d="M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10" />);
export const IconList = mk(<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />);
export const IconWallet = mk(<path d="M3 7a2 2 0 012-2h13v4M3 7v11a2 2 0 002 2h15a1 1 0 001-1v-9a1 1 0 00-1-1H5a2 2 0 01-2-2zM17 14h.01" />);
export const IconLoan = mk(<path d="M3 9l9-5 9 5M5 10v8M9 10v8M15 10v8M19 10v8M3 21h18" />);
export const IconChart = mk(<path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />);
export const IconTarget = mk(<><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4" /></>);
export const IconMore = mk(<path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth={3} />);
export const IconSettings = mk(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" /></>);
export const IconPlus = mk(<path d="M12 5v14M5 12h14" />);
export const IconTag = mk(<path d="M20 12l-8 8-9-9V3h8l9 9zM7.5 7.5h.01" />);
export const IconUsers = mk(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0113 0M16 4.6a3.5 3.5 0 010 6.8M18 14.2a6.5 6.5 0 013.5 5.8" /></>);

/* ---- additional line icons (24px grid, 1.8 stroke) ---- */
export const IconArrowDown = mk(<path d="M12 5v14M6 13l6 6 6-6" />);
export const IconArrowUp = mk(<path d="M12 19V5M6 11l6-6 6 6" />);
export const IconSwap = mk(<path d="M4 8h14l-4-4M20 16H6l4 4" />);
export const IconCard = mk(<><rect x="2.5" y="5" width="19" height="14" rx="3" /><path d="M2.5 10h19M6.5 15h4" /></>);
export const IconFile = mk(<path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6" />);
export const IconEdit = mk(<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />);
export const IconScale = mk(<path d="M12 4v16M5 20h14M5 8l-2.5 6a3 3 0 005 0zM19 8l-2.5 6a3 3 0 005 0zM5 8h14" />);
export const IconSearch = mk(<><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>);
export const IconFilter = mk(<path d="M4 6h16M7 12h10M10 18h4" />);
export const IconChevron = mk(<path d="M9 6l6 6-6 6" />);
export const IconBack = mk(<path d="M15 6l-6 6 6 6" />);
export const IconBell = mk(<path d="M6 17V11a6 6 0 1112 0v6l1.5 2h-15zM10 21h4" />);
export const IconInbox = mk(<path d="M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5" />);
export const IconPeople = IconUsers;
export const IconCalendar = mk(<><rect x="3.5" y="5" width="17" height="15" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>);
export const IconFood = mk(<path d="M7 3v8a2 2 0 002 2v8M11 3v6a2 2 0 01-4 0M17 21V3c-2 1-3.5 3.5-3.5 7 0 1.5 1 3 3.5 3" />);
export const IconBasket = mk(<path d="M3 10h18l-1.8 9a2 2 0 01-2 1.6H6.8a2 2 0 01-2-1.6zM8 10l3-6M16 10l-3-6" />);
export const IconCar = mk(<path d="M5 16V11l2-5h10l2 5v5M5 16h14M5 16v2M19 16v2M7.5 12.5h.01M16.5 12.5h.01" />);
export const IconFuel = mk(<path d="M5 20V5a1 1 0 011-1h7a1 1 0 011 1v15M4 20h11M14 9h2.5a1.5 1.5 0 011.5 1.5V16a1.5 1.5 0 003 0V8l-3-3M7.5 8h4" />);
export const IconHouse = mk(<path d="M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6" />);
export const IconBolt = mk(<path d="M13 3L5 13h6l-1 8 8-10h-6z" />);
export const IconBag = mk(<path d="M5 8h14l-1 12H6zM9 8V6a3 3 0 016 0v2" />);
export const IconHeart = mk(<path d="M12 20s-7-4.4-7-10a4 4 0 017-2.5A4 4 0 0119 10c0 5.6-7 10-7 10z" />);
export const IconBook = mk(<path d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19a2 2 0 002 2h13" />);
export const IconFilm = mk(<><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4" /></>);
export const IconRepeat = mk(<path d="M17 3l3 3-3 3M4 11V9a3 3 0 013-3h13M7 21l-3-3 3-3M20 13v2a3 3 0 01-3 3H4" />);
export const IconPlane = mk(<path d="M21 4L3 11l7 2 2 7 3-5 5 3z" />);
export const IconBriefcase = mk(<path d="M4 8h16v11H4zM9 8V5h6v3M4 13h16" />);
export const IconPercent = mk(<path d="M19 5L5 19M7 9a2 2 0 100-4 2 2 0 000 4zM17 19a2 2 0 100-4 2 2 0 000 4z" />);
export const IconGift = mk(<path d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-2-4-6-3-5 0M12 7c2-4 6-3 5 0" />);
export const IconUndo = mk(<path d="M9 7L4 12l5 5M4 12h11a5 5 0 010 10h-2" />);
export const IconSliders = mk(<path d="M5 4v7M5 15v5M12 4v2M12 10v10M19 4v9M19 17v3M3 11h4M10 6h4M17 13h4" />);
export const IconDots = IconMore;
export const IconShield = mk(<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />);
export const IconCheck = mk(<path d="M5 12.5l4.5 4.5L19 7.5" />);
export const IconWarn = mk(<path d="M12 4l9 16H3zM12 10v4M12 17h.01" />);
export const IconReceipt = mk(<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" />);
