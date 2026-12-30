import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DbService } from '../../../core/services/db.service';

/**
 * The one thing DeepWork shows instead of the app: its database is still on disk
 * and could not be read.
 *
 * Everything else the app can lose is rebuilt from the code. The tasks someone
 * has finished, the sessions they sat through and the journal they wrote exist
 * nowhere else, and the stack's default answer to an unopenable database is to
 * create a new one — a working app with nothing in it, which is the failure that
 * looks like success. So the app stops here instead, and stops *loudly*: the file
 * is named, and so is the fact that nothing has been deleted.
 *
 * What the user is offered is the honest set of options rather than a button that
 * pretends to repair anything. The file is theirs; the app's job at this point is
 * to tell them where it is and get out of the way. The backups folder beside it
 * is named too, because the guard copies the database there before every launch
 * (`src-tauri/src/db_guard.rs`), and one of those copies is usually the way back.
 */
@Component({
  selector: 'app-database-error',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './database-error.component.html',
  styleUrl: './database-error.component.css',
})
export class DatabaseErrorComponent {
  readonly db = inject(DbService);
}
