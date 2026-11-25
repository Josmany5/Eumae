/* Classroom course — the CourseView extracted to PAGES so rail rows can
 * push it (arg = course name). Lessons with check circles, Quick-check
 * quiz, Make rows. Learning stays in class; nothing routes to Chat. */

import { useState } from 'react';
import { useNav } from '../nav';
import { flashcards, COURSES, courseProgress, isCardKnown, isLessonDone, markCardKnown, markLessonDone, quizRight } from '../classroom';
import { queueBrief } from '../studio';
import { ItemMenu } from '../components/ItemMenu';
import type { PageProps } from './index';

export default function CoursePage({ arg }: PageProps) {
  const { notify, goTab } = useNav();
  const [tick, setTick] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  /* The deck opens in place: a course's cards belong under the course, not
     in a Chat brief that builds a deck the app never sees. */
  const [deck, setDeck] = useState(false);
  const [flipped, setFlipped] = useState<Record<number, boolean>>({});
  const refresh = () => {
    setTick((t) => t + 1);
    setPicked(null);
  };
  void tick;

  const name = typeof arg === 'string' ? arg : '';
  const c = COURSES[name];
  if (!c) return <div className="empty">No course here.</div>;
  const p = courseProgress(name);
  const cards = flashcards(name);
  const knownCount = cards.filter((_, i) => isCardKnown(name, i)).length;
  const answer = (choice: string) => {
    setPicked(choice);
    if (choice === quizRight(name)) notify('Correct');
  };
  return (
    <div>
      <div className="card">
        <div className="row">
          <div className="g">
            <b>{name}</b>
            <div className="xs m">Course · in progress</div>
          </div>
          <span className="tag">{p}%</span>
        </div>
        <div className="bar">
          <i style={{ width: `${p}%` }} />
        </div>
      </div>
      <div className="courseCols">
      <div>
      <h3 className="sec">Lessons</h3>
      <div className="card cardPad">
        {c.les.map((l) => {
          const done = isLessonDone(name, l.t);
          return (
            <div key={l.t} className="li">
              <button
                className={'ck' + (done ? ' d' : '')}
                aria-label={done ? `${l.t} done` : `Mark ${l.t} done`}
                onClick={() => {
                  if (!done) {
                    markLessonDone(name, l.t);
                    refresh();
                  }
                }}
              />
              <span className="g">
                {l.t}
                {done ? <div className="xs m">done</div> : null}
              </span>
              <ItemMenu
                name={l.t}
                extra={done ? undefined : [{ label: 'Mark done', onClick: () => { markLessonDone(name, l.t); refresh(); } }]}
              />
            </div>
          );
        })}
      </div>
      <div className="card cardPad">
        <button
          className="li"
          style={{ width: '100%', textAlign: 'left' }}
          onClick={() => {
            queueBrief(`Make a quiz from my ${name} course`);
            goTab('chat');
          }}
        >
          <span className="g s">Make a quiz from this course</span>
          <span className="ch">›</span>
        </button>
        {cards.length ? (
          <button
            className="li"
            style={{ width: '100%', textAlign: 'left' }}
            aria-expanded={deck}
            aria-label={deck ? 'Close the flashcards' : 'Open the flashcards'}
            onClick={() => setDeck((v) => !v)}
          >
            <span className="g s">Flashcards</span>
            <span className="xs m">
              {knownCount} of {cards.length} known {deck ? '▴' : '▾'}
            </span>
          </button>
        ) : (
          <button
            className="li"
            style={{ width: '100%', textAlign: 'left' }}
            onClick={() => {
              queueBrief(`Make a set of flashcards from my ${name} course`);
              goTab('chat');
            }}
          >
            <span className="g s">Make flashcards from this course</span>
            <span className="ch">›</span>
          </button>
        )}
        {deck
          ? cards.map(([front, back], i) => {
              const known = isCardKnown(name, i);
              const show = !!flipped[i];
              return (
                <div
                  key={front}
                  className="li"
                  style={{ cursor: 'pointer' }}
                  onClick={() => setFlipped((f) => ({ ...f, [i]: !f[i] }))}
                >
                  <button
                    className={'ck' + (known ? ' d' : '')}
                    aria-label={known ? `${front} known` : `Mark ${front} known`}
                    onClick={(e) => {
                      e.stopPropagation();
                      markCardKnown(name, i);
                      refresh();
                    }}
                  />
                  <span className="g">
                    {show ? back : front}
                    <div className="xs m">{show ? 'tap for the front' : 'tap for the back'}</div>
                  </span>
                  <ItemMenu
                    name={front}
                    openLabel={show ? 'Show the front' : 'Show the back'}
                    open={() => setFlipped((f) => ({ ...f, [i]: !f[i] }))}
                    extra={known ? undefined : [{ label: 'Mark known', onClick: () => { markCardKnown(name, i); refresh(); } }]}
                  />
                </div>
              );
            })
          : null}
      </div>
      </div>
      <div>
      <div className="card">
        <b>Quick check</b>
        <div className="qz">
          <div className="s" style={{ margin: '8px 0' }}>
            {c.q.q}
          </div>
          {[c.q.right, c.q.wrong].map((choice) => (
            <button
              key={choice}
              className={picked === null ? '' : picked === choice ? (choice === c.q.right ? 'right' : 'wrong') : ''}
              onClick={() => answer(choice)}
            >
              {choice}
            </button>
          ))}
        </div>
      </div>
      </div>
      </div>
    </div>
  );
}

