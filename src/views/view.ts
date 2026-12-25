// What a view of the book is. It gets the library (what there is to show) and the session (what
// is being attended to), and draws into an element. To try another idea, write another one of
// these and add it to the list in src/main.ts; `?view=name` opens it.
import type { Library } from '../model/library';
import type { Session } from '../session';

export interface View {
	dispose(): void;
}

export type CreateView = (host: HTMLElement, library: Library, session: Session) => View;
