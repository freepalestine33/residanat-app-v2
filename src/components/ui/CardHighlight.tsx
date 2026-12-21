import React, { useEffect, useRef, useState } from 'react';
import { Highlighter } from 'lucide-react';
import { splitHighlightedText } from '../../lib/cardHighlights';

const HIGHLIGHTS_CHANGED_EVENT = 'residanat:card-highlights-updated';

function cardHighlightsKey(lectureId: string, cardId: string) {
  return `sa_card_highlights_v1:${lectureId}.${cardId}`;
}

function readHighlights(key: string): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(stored) ? stored.filter((item): item is string => typeof item === 'string' && item.length > 0) : [];
  } catch (reason) {
    console.warn('Could not read saved card highlights.', reason);
    return [];
  }
}

interface CardHighlightButtonProps {
  lectureId: string;
  cardId: string;
}

export const CardHighlightButton: React.FC<CardHighlightButtonProps> = ({ lectureId, cardId }) => {
  const [feedback, setFeedback] = useState('');
  const button = useRef<HTMLButtonElement>(null);
  const selectedRange = useRef<Range | null>(null);
  const key = cardHighlightsKey(lectureId, cardId);
  const cardKey = `${lectureId}.${cardId}`;
  useEffect(() => {
    selectedRange.current = null;
    setFeedback('');
  }, [key]);

  const captureSelection = () => {
    const selection = window.getSelection();
    if (selection?.rangeCount && !selection.isCollapsed && selection.toString().trim()) {
      selectedRange.current = selection.getRangeAt(0).cloneRange();
    }
  };

  useEffect(() => {
    const clearSelectionOutsideButton = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !button.current?.contains(event.target)) {
        selectedRange.current = null;
      }
    };
    document.addEventListener('selectionchange', captureSelection);
    document.addEventListener('pointerdown', clearSelectionOutsideButton, true);
    return () => {
      document.removeEventListener('selectionchange', captureSelection);
      document.removeEventListener('pointerdown', clearSelectionOutsideButton, true);
    };
  }, []);

  const highlightSelection = () => {
    const selection = window.getSelection();
    const liveRange = selection?.rangeCount ? selection.getRangeAt(0) : null;
    const range = liveRange && !liveRange.collapsed ? liveRange : selectedRange.current;
    const selectedText = range?.toString().trim();
    const card = Array.from(document.querySelectorAll<HTMLElement>('[data-card-key]'))
      .find((element) => element.dataset.cardKey === cardKey);
    const rangeNode = range?.commonAncestorContainer;
    const rangeElement = rangeNode instanceof Element ? rangeNode : rangeNode?.parentElement;
    const source = rangeElement?.closest('.card-highlight-source');

    if (!selectedText || !card || !source || !card.contains(source)) {
      selectedRange.current = null;
      setFeedback('Sélectionnez une portion de texte de cette carte.');
      return;
    }

    const highlights = readHighlights(key);
    const removing = highlights.includes(selectedText);
    const updated = removing
      ? highlights.filter((highlight) => highlight !== selectedText)
      : [...highlights, selectedText];
    try {
      localStorage.setItem(key, JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent(HIGHLIGHTS_CHANGED_EVENT, { detail: { key, highlights: updated } }));
      selection?.removeAllRanges();
      selectedRange.current = null;
      setFeedback(removing ? 'Surlignage retiré.' : 'Texte surligné. Cliquez dessus pour le rechercher.');
    } catch (reason) {
      setFeedback(reason instanceof Error ? reason.message : String(reason));
    }
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        className="card-web-search-button"
        aria-label="Surligner le texte sélectionné"
        title="Sélectionnez du texte sur la carte, puis cliquez pour le surligner"
        onPointerDown={captureSelection}
        onMouseDown={(event) => event.preventDefault()}
        onClick={highlightSelection}
      >
        <Highlighter size={17} aria-hidden="true" />
      </button>
      {feedback && <span className="sr-only" role="status" aria-live="polite">{feedback}</span>}
    </>
  );
};

interface CardHighlightTextProps {
  lectureName: string;
  lectureId: string;
  cardId: string;
  text: string;
}

export const CardHighlightText: React.FC<CardHighlightTextProps> = ({ lectureName, lectureId, cardId, text }) => {
  const key = cardHighlightsKey(lectureId, cardId);
  const [highlights, setHighlights] = useState<string[]>(() => readHighlights(key));

  useEffect(() => {
    setHighlights(readHighlights(key));
    const refresh = (event: Event) => {
      if (event instanceof CustomEvent) {
        const detail = event.detail as { key?: unknown; highlights?: unknown } | null;
        if (detail?.key === key && Array.isArray(detail.highlights)) {
          setHighlights(detail.highlights.filter((item): item is string => typeof item === 'string'));
          return;
        }
      }
      setHighlights(readHighlights(key));
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) refresh(event);
    };
    window.addEventListener(HIGHLIGHTS_CHANGED_EVENT, refresh);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(HIGHLIGHTS_CHANGED_EVENT, refresh);
      window.removeEventListener('storage', onStorage);
    };
  }, [key]);

  const searchHighlight = (phrase: string) => {
    const query = `${lectureName} ${phrase}`;
    window.open(`https://www.google.com/search?q=${encodeURIComponent(query)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <span className="card-highlight-source">
      {splitHighlightedText(text, highlights).map((part, index) => part.highlighted ? (
        <mark
          key={`${index}-${part.text}`}
          className="card-highlight-link"
          role="link"
          tabIndex={0}
          title={`Rechercher « ${part.text} » sur le Web`}
          aria-label={`Rechercher « ${part.text} » sur le Web`}
          onClick={() => searchHighlight(part.text)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              searchHighlight(part.text);
            }
          }}
        >
          {part.text}
        </mark>
      ) : <React.Fragment key={index}>{part.text}</React.Fragment>)}
    </span>
  );
};
