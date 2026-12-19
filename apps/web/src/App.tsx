import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { Toaster } from 'sonner';
import { AuthProvider, useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { ForgotPasswordPage, LoginPage, SignupPage, VerifyEmailPage } from '@/pages/auth/AuthPages';
import { GuestOnly, RequireAuth, Splash } from '@/pages/app/Guard';
import { ComparePage, HistoryPage } from '@/pages/app/HistoryPages';
import { NewScanPage } from '@/pages/app/NewScanPage';
import { OnboardingPage } from '@/pages/app/Onboarding';
import { ScanPage } from '@/pages/app/ScanPage';
import { SettingsPage } from '@/pages/app/SettingsPage';
import { AppShell } from '@/pages/app/Shell';
import { DevMailPage } from '@/pages/dev/DevMailPage';
import { LandingPage, NotFoundPage } from '@/pages/LandingPage';

function Home() {
  const { status } = useAuth();
  if (status === 'loading') return <Splash />;
  return status === 'signedIn' ? <Navigate to="/app" replace /> : <LandingPage />;
}

function ThemedToaster() {
  const { theme } = useTheme();
  return <Toaster position="bottom-center" theme={theme} toastOptions={{ className: 'font-sans' }} />;
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/signup" element={<GuestOnly><SignupPage /></GuestOnly>} />
          <Route path="/login" element={<GuestOnly><LoginPage /></GuestOnly>} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/onboarding" element={<RequireAuth onboarding><OnboardingPage /></RequireAuth>} />
          <Route path="/app" element={<RequireAuth><AppShell /></RequireAuth>}>
            <Route index element={<NewScanPage />} />
            <Route path="history" element={<HistoryPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="scans/:id" element={<ScanPage />} />
            <Route path="scans/:id/compare/:otherId" element={<ComparePage />} />
          </Route>
          {import.meta.env.DEV && <Route path="/dev/mail" element={<DevMailPage />} />}
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
        <ThemedToaster />
      </AuthProvider>
    </BrowserRouter>
  );
}
