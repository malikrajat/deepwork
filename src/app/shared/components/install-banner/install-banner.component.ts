import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { InstallService } from '../../../core/services/install.service';

@Component({
  selector: 'app-install-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './install-banner.component.html',
  styleUrl: './install-banner.component.css',
})
export class InstallBannerComponent {
  protected readonly install = inject(InstallService);
}
