/* Classroom section — the SectionView extracted to PAGES (arg = section
 * name): CX8 blurb + Digest distill card + yours/discover rows + create
 * CTA. Row routing follows the mockup's CXROW12. */

import { useState } from 'react';
import { useNav } from '../nav';
import { SECTIONS, COURSE_ORDER, addDigest, digestItems, removeDigest } from '../classroom';
import { queueBrief } from '../studio';
import { Icon } from '../components/shell/icons';
import { ItemMenu } from '../components/ItemMenu';
import type { PageProps } from './index';

export default function CxSectionPage({ arg }: PageProps) {
  const { go, goTab, notify } = useNav();
  const [link, setLink] = useState('');
  const [tick, setTick] = useState(0);

  const name = typeof arg === 'string' ? arg : '';
  const sec = SECTIONS[name];
  if (!sec) return <div className="empty">No section here.</div>;

  const toChat = (brief: string) => {
    queueBrief(brief);
    goTab('chat');
  };

  /* What the Digest actually holds: the rows you kept, in front of the
     mockup's three until you keep one. */
  const digestRows = name === 'Digest' ? digestItems() : [];
  const refresh = () => setTick((t) => t + 1);
  void tick;

  /* Keep the link, then hand it to Chat — where Eumae actually reads it.
     Before this, the pill swallowed the link and the Digest stayed a
     three-row example forever. */
  const keep = (raw: string) => {
    const v = raw.trim();
    if (!v) return;
    notify(addDigest(v));
    setLink('');
    refresh();
    if (!digestRows.some((d) => (d.u ?? d.t).toLowerCase() === v.toLowerCase())) {
      toChat(`Distill this into its main argument, the tactics worth stealing, and what to ignore: ${v}`);
    }
  };

  const openRow = (row: string) => {
    if (name === 'Courses') {
      const hit = COURSE_ORDER.find((c) => row.startsWith(c));
      if (hit) {
        go('course', hit);
        return;
      }
    }
    if (name === 'App tutorials') {
      go('tut', row);
      return;
    }
    if (name === 'Training') {
      const courseHit = COURSE_ORDER.find((c) => row.toLowerCase().includes(c.toLowerCase()));
      if (courseHit) {
        go('course', courseHit);
        return;
      }
      toChat(`Continue my ${row} training`);
      return;
    }
    toChat(`Preview: ${row}`);
  };

  return (
    <div>
      <div className="card">
        <div className="s">{sec.blurb}</div>
      </div>
      {name === 'Digest' ? (
        /* The distill card: one pill that keeps the link and hands it to Chat,
           where Eumae actually reads it. The rows below are what you kept. */
        <div className="qaBar" style={{ margin: '12px 0 4px' }}>
          <input
            className="qaIn"
            placeholder="Paste a link to keep and distill…"
            aria-label="Paste a link to keep and distill"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') keep(link); }}
          />
          <button
            className="qaSend"
            disabled={!link.trim()}
            aria-label="Keep it and distill in Chat"
            onClick={() => keep(link)}
          >
            <Icon name="up" />
          </button>
        </div>
      ) : null}
      <h3 className="sec">Yours</h3>
      <div className="card cardPad">
        {name === 'Digest' ? (
          digestRows.length ? (
            digestRows.map((d, i) => (
              <div key={`${d.t}-${i}`} className="li">
                <span className="g">
                  <b>{d.t}</b>
                  <div className="xs m">{d.d}</div>
                </span>
                <ItemMenu
                  name={d.t}
                  openLabel="Distill in Chat"
                  open={() => toChat(`Distill this into its main argument, the tactics worth stealing, and what to ignore: ${d.u ?? d.t}`)}
                  extra={[{ label: 'Forget it', danger: true, onClick: () => { removeDigest(i); refresh(); } }]}
                />
              </div>
            ))
          ) : (
            <div className="xs m">Nothing kept yet. Paste a link above and it lands here.</div>
          )
        ) : (
          sec.yours.map((row) => (
            <button key={row} className="li" style={{ width: '100%', textAlign: 'left' }} onClick={() => openRow(row)}>
              <span className="g"><b>{row}</b></span>
              <span className="ch">›</span>
            </button>
          ))
        )}
      </div>
      {sec.discover.length ? (
        <>
          <h3 className="sec">Discover</h3>
          <div className="card cardPad">
            {sec.discover.map((row) => (
              <button key={row} className="li" style={{ width: '100%', textAlign: 'left' }} onClick={() => openRow(row)}>
                <span className="g"><b>{row}</b></span>
                <span className="ch">›</span>
              </button>
            ))}
          </div>
        </>
      ) : null}
      {sec.create ? (
        <div className="card cardPad">
          <button className="li" style={{ width: '100%', textAlign: 'left' }} onClick={() => toChat(`${sec.create}: `)}>
            <span className="g s">{sec.create}</span>
            <span className="ch">›</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
