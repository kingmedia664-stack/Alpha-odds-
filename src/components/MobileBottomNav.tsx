import { useEffect, useState } from 'react';
import { CalendarDays, Crown, Radio, Sparkles, UserCheck } from 'lucide-react';

interface MobileBottomNavProps {
  liveCount: number;
  hasPaidAccess: boolean;
}

const NAV_ITEMS = [
  { id: 'live', label: 'Scores', href: '#live', icon: Radio },
  { id: 'fixtures', label: 'Fixtures', href: '#fixtures', icon: CalendarDays },
  { id: 'ai-lab', label: 'AI Lab', href: '#ai-lab', icon: Sparkles },
  { id: 'plans', label: 'Plans', href: '#plans', icon: Crown },
  { id: 'my-picks', label: 'Picks', href: '#my-picks', icon: UserCheck },
] as const;

export function MobileBottomNav({ liveCount, hasPaidAccess }: MobileBottomNavProps) {
  const [activeId, setActiveId] = useState<string>('live');

  useEffect(() => {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return;
    const sectionIds = NAV_ITEMS.map((n) => n.id);
    const elements = sectionIds
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target?.id) {
          setActiveId(visible[0].target.id);
        }
      },
      {
        rootMargin: '-25% 0px -55% 0px',
        threshold: [0.1, 0.25, 0.5],
      },
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return (
    <nav
      aria-label="Mobile quick navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-white/10 bg-[var(--ao-chrome)] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-5 items-center max-w-lg mx-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeId === item.id;
          const emphasizePlans = item.id === 'plans' && !hasPaidAccess && !isActive;
          return (
            <a
              key={item.id}
              href={item.href}
              onClick={() => setActiveId(item.id)}
              aria-current={isActive ? 'location' : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-2 min-h-[52px] text-[10px] font-bold uppercase tracking-wide transition-colors ${
                isActive
                  ? 'text-[#FF3366]'
                  : emphasizePlans
                    ? 'text-amber-400'
                    : 'text-white/65 hover:text-white'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-2 h-[2px] bg-[#FF0046]"
                />
              )}
              <span className="relative inline-flex items-center justify-center">
                <Icon className="w-[18px] h-[18px]" strokeWidth={isActive ? 2.3 : 1.9} />
                {item.id === 'live' && liveCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-0.5 -right-1.5 min-w-[14px] h-[14px] px-0.5 rounded-sm bg-[#E11D48] text-[9px] font-[family-name:var(--font-mono)] font-bold text-white flex items-center justify-center leading-none tabular-nums"
                  >
                    {liveCount > 9 ? '9+' : liveCount}
                  </span>
                )}
              </span>
              <span>{item.label}</span>
            </a>
          );
        })}
      </div>
    </nav>
  );
}
