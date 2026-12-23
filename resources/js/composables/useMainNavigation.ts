import { House } from '@lucide/vue';
import { t } from '@/lib/i18n';
import { dashboard } from '@/routes';
import type { NavItem } from '@/types';

export function useMainNavigation(): NavItem[] {
    return [{ title: t('nav.homes'), href: dashboard(), icon: House }];
}
