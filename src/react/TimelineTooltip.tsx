import { cloneElement, createContext, useContext, type ReactElement, type ReactNode } from "react";

export type TimelineTooltipRenderer = (content: string, child: ReactElement) => ReactNode;

export const TimelineTooltipContext = createContext<TimelineTooltipRenderer | undefined>(undefined);

/** Keep native tooltips by default; hosts can supply their own presentation. */
export function TimelineTooltip({ children }: { children: ReactElement<{ title?: string }> }) {
  const render = useContext(TimelineTooltipContext);
  const content = children.props.title;
  return render && content
    ? render(content, cloneElement(children, { title: undefined }))
    : children;
}
