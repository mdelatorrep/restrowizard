import React, { useCallback, useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Shield, KeyRound, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { isDemoUserId } from '@/lib/demo';

interface EnrolledTotp {
  id: string;
  qrCode: string;
  secret: string;
}

export const AccountSecurityCard: React.FC = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const isDemo = isDemoUserId(user?.id);

  // Password modal state
  const [pwdDialogOpen, setPwdDialogOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  // MFA (TOTP) state
  const [mfaLoading, setMfaLoading] = useState(true);
  const [verifiedFactorId, setVerifiedFactorId] = useState<string | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  const [pendingEnrollment, setPendingEnrollment] = useState<EnrolledTotp | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [verifyingCode, setVerifyingCode] = useState(false);

  const loadMfaFactors = useCallback(async () => {
    if (!user || isDemo) {
      setMfaLoading(false);
      return;
    }
    setMfaLoading(true);
    try {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw error;
      const activeTotp = data?.totp?.find((f) => f.status === 'verified') ?? null;
      setVerifiedFactorId(activeTotp?.id ?? null);
    } catch (err) {
      console.error('[security] error listing MFA factors:', err);
    } finally {
      setMfaLoading(false);
    }
  }, [user, isDemo]);

  useEffect(() => {
    void loadMfaFactors();
  }, [loadMfaFactors]);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isDemo) {
      toast({
        title: 'Cuenta demo protegida',
        description: 'No se puede cambiar la contraseña de las cuentas públicas de demostración.',
        variant: 'destructive',
      });
      return;
    }
    if (newPassword.length < 8) {
      toast({
        title: 'Contraseña muy corta',
        description: 'Usa al menos 8 caracteres.',
        variant: 'destructive',
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      toast({
        title: 'Las contraseñas no coinciden',
        description: 'Verifica que ambos campos sean idénticos.',
        variant: 'destructive',
      });
      return;
    }

    setSavingPassword(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      toast({
        title: 'Contraseña actualizada',
        description: 'Tu nueva contraseña ya está activa.',
      });
      setNewPassword('');
      setConfirmPassword('');
      setPwdDialogOpen(false);
    } catch (err) {
      toast({
        title: 'No se pudo actualizar la contraseña',
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
        variant: 'destructive',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleToggleMfa = async (checked: boolean) => {
    if (isDemo) {
      toast({
        title: 'Cuenta demo protegida',
        description: 'La autenticación de dos factores no está disponible en la cuenta demo.',
      });
      return;
    }

    if (checked) {
      setEnrolling(true);
      try {
        const { data, error } = await supabase.auth.mfa.enroll({
          factorType: 'totp',
          friendlyName: 'RestroWizard Authenticator',
        });
        if (error) throw error;
        setPendingEnrollment({
          id: data.id,
          qrCode: data.totp.qr_code,
          secret: data.totp.secret,
        });
        setTotpCode('');
      } catch (err) {
        toast({
          title: 'Error activando 2FA',
          description: err instanceof Error ? err.message : 'No se pudo iniciar la configuración TOTP.',
          variant: 'destructive',
        });
      } finally {
        setEnrolling(false);
      }
    } else if (verifiedFactorId) {
      setEnrolling(true);
      try {
        const { error } = await supabase.auth.mfa.unenroll({ factorId: verifiedFactorId });
        if (error) throw error;
        setVerifiedFactorId(null);
        toast({
          title: '2FA desactivado',
          description: 'La verificación en dos pasos fue removida de tu cuenta.',
        });
      } catch (err) {
        toast({
          title: 'No se pudo desactivar 2FA',
          description: err instanceof Error ? err.message : 'Intenta nuevamente.',
          variant: 'destructive',
        });
      } finally {
        setEnrolling(false);
      }
    }
  };

  const handleVerifyTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingEnrollment || totpCode.trim().length < 6) return;
    setVerifyingCode(true);
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId: pendingEnrollment.id,
        code: totpCode.trim(),
      });
      if (error) throw error;
      setVerifiedFactorId(pendingEnrollment.id);
      setPendingEnrollment(null);
      setTotpCode('');
      toast({
        title: 'Autenticación de dos factores activada',
        description: 'Tu cuenta ahora requiere código de tu app autenticadora.',
      });
    } catch (err) {
      toast({
        title: 'Código inválido',
        description: err instanceof Error ? err.message : 'Verifica el código de 6 dígitos e intenta de nuevo.',
        variant: 'destructive',
      });
    } finally {
      setVerifyingCode(false);
    }
  };

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 font-headline">
            <Shield className="h-5 w-5" />
            Seguridad
          </CardTitle>
          <CardDescription>Protege el acceso a tu restaurante con contraseña segura y 2FA</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {isDemo && (
            <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>
                Estás en una cuenta de demostración pública. El cambio de contraseña y el 2FA se habilitan al crear tu propia cuenta.
              </span>
            </div>
          )}

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="font-medium">Contraseña de acceso</p>
              <p className="text-sm text-muted-foreground">
                Actualiza tu contraseña periódicamente para proteger los datos financieros.
              </p>
            </div>
            <Button
              variant="outline"
              disabled={isDemo}
              onClick={() => setPwdDialogOpen(true)}
            >
              <KeyRound className="h-4 w-4 mr-2" />
              Cambiar contraseña
            </Button>
          </div>

          <Separator />

          <div className="flex items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <p className="font-medium">Autenticación de dos factores (2FA)</p>
                {verifiedFactorId && (
                  <Badge variant="secondary" className="gap-1 text-emerald-700 bg-emerald-500/15">
                    <CheckCircle2 className="h-3 w-3" /> Activo
                  </Badge>
                )}
              </div>
              <p className="text-sm text-muted-foreground">
                Usa Google Authenticator, Authy o 1Password para validar tus inicios de sesión.
              </p>
            </div>
            {mfaLoading ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            ) : (
              <Switch
                checked={!!verifiedFactorId}
                disabled={isDemo || enrolling}
                onCheckedChange={(checked) => void handleToggleMfa(checked)}
                aria-label="Activar autenticación de dos factores"
              />
            )}
          </div>
        </CardContent>
      </Card>

      {/* Dialog: Cambiar contraseña */}
      <Dialog open={pwdDialogOpen} onOpenChange={setPwdDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cambiar contraseña</DialogTitle>
            <DialogDescription>
              Ingresa una nueva contraseña de al menos 8 caracteres.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleChangePassword} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="new-password">Nueva contraseña</Label>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={8}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm-password">Confirmar nueva contraseña</Label>
              <Input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={8}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPwdDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={savingPassword}>
                {savingPassword && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                Guardar contraseña
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog: Enrolamiento TOTP 2FA */}
      <Dialog
        open={!!pendingEnrollment}
        onOpenChange={(open) => {
          if (!open) setPendingEnrollment(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Configurar autenticación de dos factores</DialogTitle>
            <DialogDescription>
              Escanea el código QR con tu aplicación autenticadora e ingresa el código de 6 dígitos.
            </DialogDescription>
          </DialogHeader>
          {pendingEnrollment && (
            <form onSubmit={handleVerifyTotp} className="space-y-4">
              <div className="flex flex-col items-center gap-3 rounded-lg border bg-white p-4">
                <img
                  src={pendingEnrollment.qrCode}
                  alt="Código QR para autenticación 2FA"
                  className="h-44 w-44"
                />
                <p className="text-xs text-muted-foreground text-center break-all">
                  Clave manual: <code className="font-mono text-foreground">{pendingEnrollment.secret}</code>
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="totp-code">Código de 6 dígitos</Label>
                <Input
                  id="totp-code"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  placeholder="000000"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setPendingEnrollment(null)}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={verifyingCode || totpCode.length !== 6}>
                  {verifyingCode && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                  Verificar y activar
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};
