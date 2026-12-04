// The plus and its list (plusList.ts). One door: what he can add, then what he can do here.
import {useRef, useState} from 'react';
import {AcademicCapIcon, BookOpenIcon, DocumentTextIcon, LinkIcon, MapIcon, PaperClipIcon, PauseCircleIcon, PlusIcon} from '@heroicons/react/24/outline';
import {useDismiss} from './useDismiss';
import type {PlusGroup, PlusId} from './plusList';

const ICON: Record<PlusId, typeof PlusIcon> = {file: PaperClipIcon, link: LinkIcon, 'draft-map': MapIcon, 'tutor-mode': PauseCircleIcon, test: AcademicCapIcon, lesson: BookOpenIcon, 'change-map': DocumentTextIcon};

export function Plus({groups, onFiles, onPick}: {groups: PlusGroup[]; onFiles: (files: File[]) => void; onPick: (id: Exclude<PlusId, 'file'>) => void}) {
  const [menu, setMenu] = useState(false);
  const ref = useDismiss(menu, () => setMenu(false));
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div className="p-pop-anchor p-attach" ref={ref}>
      <button type="button" className="p-icon-btn" aria-label="Add something, or do something here" data-tip="Add or do something here" aria-expanded={menu} aria-haspopup="menu" onClick={() => setMenu(!menu)}><PlusIcon /></button>
      {menu && (
        <div className="p-pop p-menu p-plus-menu" role="menu" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setMenu(false); } }}>
          {groups.map(g => <div key={g.label} role="group" aria-label={g.label}>
            <span className="p-menu-label">{g.label}</span>
            {g.items.map(it => { const Icon = ICON[it.id]; return (
              <button key={it.id} type="button" className="p-menu-item" role="menuitem"
                onClick={() => { setMenu(false); if (it.id === 'file') fileRef.current?.click(); else onPick(it.id); }}>
                <Icon aria-hidden="true" /><span>{it.label}</span>
              </button>); })}
          </div>)}
        </div>
      )}
      <input ref={fileRef} type="file" accept="application/pdf,image/png,image/jpeg,image/webp,image/gif" multiple hidden onChange={e => { const fs = [...(e.target.files ?? [])]; e.target.value = ''; if (fs.length) onFiles(fs); }} />
    </div>
  );
}
