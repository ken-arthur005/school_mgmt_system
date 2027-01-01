import { createLink } from '@tanstack/react-router';
import { ArrowRight, type LucideIcon } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** The look of every big button that opens a task. */
export const taskTile =
  'group flex min-h-24 items-center gap-4 rounded-xl p-4 shadow-panel transition-[transform,box-shadow] duration-200 ease-out outline-none hover:-translate-y-0.5 focus-visible:ring-[3px] focus-visible:ring-ring/60 active:scale-[0.98]';

function TaskAnchor({
  icon: Icon,
  title,
  hint,
  className,
  ...props
}: Omit<ComponentProps<'a'>, 'children'> & { icon: LucideIcon; title: string; hint: string }) {
  return (
    <a className={cn(taskTile, 'bg-card', className)} {...props}>
      <span className="grid size-12 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground">
        <Icon className="size-6" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-bold">{title}</span>
        <span className="block text-sm text-muted-foreground">{hint}</span>
      </span>
      <ArrowRight
        className="size-5 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:translate-x-1"
        aria-hidden
      />
    </a>
  );
}

/** A big button that opens a task. Takes the router's `to` and `params`. */
export const TaskLink = createLink(TaskAnchor);
