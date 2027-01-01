import { ChevronDown } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Button } from '@/components/ui/button';
import { importCopy } from '../copy';

/** A block that starts closed, for things people may want to look at but needn't. */
export function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group rounded-xl bg-card p-4 text-card-foreground shadow-panel sm:p-5 print:hidden">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60 [&::-webkit-details-marker]:hidden">
        <h2 className="text-lg font-bold">{title}</h2>
        <ChevronDown
          className="size-5 shrink-0 transition-transform duration-200 group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <div className="pt-2">{children}</div>
    </details>
  );
}

const AT_A_TIME = 50;

/** A list that could be hundreds long: some at a time on screen, everything on paper. */
export function LongList<T>({
  items,
  render,
}: {
  items: readonly T[];
  render: (item: T) => ReactNode;
}) {
  const [shown, setShown] = useState(AT_A_TIME);
  const rest = items.length - shown;
  return (
    <>
      <ul className="divide-y">{items.slice(0, shown).map(render)}</ul>
      {rest > 0 && (
        <>
          <ul className="hidden divide-y print:block">{items.slice(shown).map(render)}</ul>
          <Button
            variant="outline"
            className="mt-3 print:hidden"
            onClick={() => {
              setShown(shown + AT_A_TIME);
            }}
          >
            {importCopy.people.more(Math.min(rest, AT_A_TIME))}
          </Button>
        </>
      )}
    </>
  );
}
