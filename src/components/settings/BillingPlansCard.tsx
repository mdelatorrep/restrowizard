import React, { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Check, CreditCard, Loader2, Sparkles } from 'lucide-react';
import { useSubscription } from '@/hooks/useSubscription';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/useAuth';
import { isDemoUserId } from '@/lib/demo';

const STATUS_LABELS: Record<string, { label: string; className: string }> = {
  trial: { label: 'Prueba gratuita (14 días)', className: 'bg-blue-500/15 text-blue-700 dark:text-blue-300' },
  active: { label: 'Activo', className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  past_due: { label: 'Pago pendiente', className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  cancelled: { label: 'Cancelado', className: 'bg-destructive/15 text-destructive' },
};

const formatCOP = (amount: number) =>
  new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(amount);

export const BillingPlansCard: React.FC = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const isDemo = isDemoUserId(user?.id);
  const { plans, subscription, currentPlan, loading, saving, selectPlan } = useSubscription();
  const [yearly, setYearly] = useState(subscription?.billing_cycle === 'yearly');

  const statusMeta = STATUS_LABELS[subscription?.status ?? 'trial'] ?? STATUS_LABELS.trial;

  const handleSelect = async (planId: string) => {
    if (isDemo) {
      toast({
        title: 'Modo demostración',
        description: 'Crea tu cuenta para activar un plan para tu restaurante.',
      });
      return;
    }
    const res = await selectPlan(planId, yearly ? 'yearly' : 'monthly');
    if (res.ok) {
      toast({
        title: 'Plan actualizado',
        description: 'Tu preferencia de plan fue guardada correctamente.',
      });
    } else {
      toast({
        title: 'No se pudo cambiar el plan',
        description: res.error,
        variant: 'destructive',
      });
    }
  };

  if (loading) {
    return (
      <Card>
        <CardContent className="p-6 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Cargando información de tu plan…
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 font-headline">
              <CreditCard className="h-5 w-5" />
              Tu suscripción
            </CardTitle>
            <CardDescription>
              Plan actual: <strong className="text-foreground">{currentPlan.name}</strong> · Hasta{' '}
              {currentPlan.max_team_members} usuarios · {currentPlan.max_ai_requests_daily} consultas IA/día
            </CardDescription>
          </div>
          <Badge className={statusMeta.className}>{statusMeta.label}</Badge>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 border-t pt-4">
          <div className="flex items-center gap-3">
            <Switch id="billing-cycle" checked={yearly} onCheckedChange={setYearly} />
            <Label htmlFor="billing-cycle" className="cursor-pointer">
              Facturación anual <Badge variant="outline" className="ml-1">2 meses gratis</Badge>
            </Label>
          </div>
          {subscription?.trial_ends_at && subscription.status === 'trial' && (
            <p className="text-xs text-muted-foreground">
              Fin del periodo de prueba:{' '}
              {new Date(subscription.trial_ends_at).toLocaleDateString('es-CO')}
            </p>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        {plans.map((plan) => {
          const isCurrent = currentPlan.id === plan.id;
          const displayPrice = yearly ? Math.round(plan.price_yearly_cop / 12) : plan.price_monthly_cop;
          const isRecommended = plan.id === 'pro';

          return (
            <Card
              key={plan.id}
              className={`flex flex-col ${isRecommended ? 'border-primary shadow-sm' : ''}`}
            >
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-lg">{plan.name}</CardTitle>
                  {isRecommended && (
                    <Badge variant="default" className="gap-1 text-xs">
                      <Sparkles className="h-3 w-3" /> Recomendado
                    </Badge>
                  )}
                </div>
                <CardDescription className="min-h-[40px]">{plan.description}</CardDescription>
                <div className="pt-2">
                  <span className="text-2xl font-bold">{formatCOP(displayPrice)}</span>
                  <span className="text-xs text-muted-foreground"> / mes{yearly ? ' (facturado anual)' : ''}</span>
                </div>
              </CardHeader>
              <CardContent className="flex flex-col flex-1 justify-between gap-4">
                <ul className="space-y-2 text-sm">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <Check className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
                <Button
                  variant={isCurrent ? 'secondary' : isRecommended ? 'default' : 'outline'}
                  disabled={isCurrent || saving}
                  onClick={() => void handleSelect(plan.id)}
                  className="w-full"
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                  {isCurrent ? 'Plan actual' : `Elegir ${plan.name}`}
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
};
