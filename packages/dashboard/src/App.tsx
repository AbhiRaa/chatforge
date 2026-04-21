import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './hooks/use-auth.js';
import { ProtectedRoute } from './components/ProtectedRoute.js';
import { ErrorBoundary } from './components/ErrorBoundary.js';
import { AppShell } from './components/layout/AppShell.js';
import { LoginPage } from './pages/LoginPage.js';
import { DashboardPage } from './pages/DashboardPage.js';
import { ConversationsPage } from './pages/ConversationsPage.js';
import { ConversationDetailPage } from './pages/ConversationDetailPage.js';
import { KnowledgePage } from './pages/KnowledgePage.js';
import { KnowledgeDetailPage } from './pages/KnowledgeDetailPage.js';
import { WidgetConfigPage } from './pages/WidgetConfigPage.js';
import { AnalyticsPage } from './pages/AnalyticsPage.js';
import { SettingsPage } from './pages/SettingsPage.js';
import { IntegrationsPage } from './pages/IntegrationsPage.js';
import { LeadsPage } from './pages/LeadsPage.js';
import { LeadReviewPage } from './pages/LeadReviewPage.js';
import { ApiKeysPage } from './pages/ApiKeysPage.js';
import { UsagePage } from './pages/UsagePage.js';
import { SchedulersPage } from './pages/SchedulersPage.js';
import { DialogsPage } from './pages/DialogsPage.js';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage.js';
import { ResetPasswordPage } from './pages/ResetPasswordPage.js';
import { AcceptInvitePage } from './pages/AcceptInvitePage.js';
import { ToastProvider } from './components/ui/Toast.js';
import { ThemeProvider } from './hooks/use-theme.js';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

export function App() {
  return (
    <ErrorBoundary>
    <ThemeProvider>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/accept-invite" element={<AcceptInvitePage />} />
            <Route
              element={
                <ProtectedRoute>
                  <AppShell />
                </ProtectedRoute>
              }
            >
              <Route path="/" element={<DashboardPage />} />
              <Route path="/conversations" element={<ConversationsPage />} />
              <Route path="/conversations/:id" element={<ConversationDetailPage />} />
              <Route path="/knowledge" element={<KnowledgePage />} />
              <Route path="/knowledge/:id" element={<KnowledgeDetailPage />} />
              <Route path="/widget" element={<WidgetConfigPage />} />
              <Route path="/analytics" element={<AnalyticsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/integrations" element={<IntegrationsPage />} />
              <Route path="/leads" element={<LeadsPage />} />
              <Route path="/leads/review" element={<LeadReviewPage />} />
              <Route path="/api-keys" element={<ApiKeysPage />} />
              <Route path="/usage" element={<UsagePage />} />
              <Route path="/schedulers" element={<SchedulersPage />} />
              {import.meta.env.DEV && (
                <Route path="/dev/dialogs" element={<DialogsPage />} />
              )}
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
    </ThemeProvider>
    </ErrorBoundary>
  );
}
