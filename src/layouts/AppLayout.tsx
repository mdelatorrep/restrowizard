import React, { lazy, Suspense } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { SidebarProvider } from '@/components/ui/sidebar';
import { AppSidebar } from '@/components/navigation/AppSidebar';
import { AppHeader } from '@/components/navigation/AppHeader';
import { WorkingAsBar } from '@/components/consultant/WorkingAsBar';
import { useUserType } from '@/hooks/useUserType';
// B-22: el copiloto (markdown, resaltador y Mermaid) se carga aparte, no en el paquete inicial.
const CopilotChat = lazy(() => import('@/components/CopilotChat'));
import { BrandThemeProvider } from '@/components/brand/BrandThemeProvider';
import { RouteErrorBoundary } from '@/components/errors/RouteErrorBoundary';
import { DemoBar } from '@/components/demo/DemoBar';
import { useRestaurantLocaleSync } from '@/hooks/useRestaurantLocaleSync';

interface AppLayoutProps {
  requiredUserType?: 'restaurant_owner' | 'consultant';
}

/**
 * App layout component - renders sidebar, header, and content.
 * Authentication and onboarding checks are handled by OnboardingGuard.
 */
const AppLayout: React.FC<AppLayoutProps> = ({ requiredUserType }) => {
  const { userType } = useUserType();
  const location = useLocation();
  useRestaurantLocaleSync();
  
  // Use the actual userType for rendering, fallback to required for initial render
  const effectiveUserType = userType || requiredUserType || 'restaurant_owner';

  return (
    <BrandThemeProvider>
      <SidebarProvider>
        <div className="min-h-screen flex w-full bg-background">
          <AppSidebar userType={effectiveUserType} />
          <main className="flex-1 min-w-0 flex flex-col min-h-screen">
            <DemoBar />
            <AppHeader />
            {effectiveUserType === 'consultant' && <WorkingAsBar />}
             <div className="flex-1 p-4 md:p-6 overflow-auto">
              <RouteErrorBoundary key={location.pathname} label={location.pathname}>
                <Outlet />
              </RouteErrorBoundary>
            </div>
          </main>
          <Suspense fallback={null}>
            <CopilotChat />
          </Suspense>
        </div>
      </SidebarProvider>
    </BrandThemeProvider>
  );
};

export default AppLayout;
