import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { HealthBanner } from '../components/HealthBanner';
import { buttonClass } from '../components/buttonClass';
import { usePlatform } from '../hooks/usePlatform';

export function SettingsPage() {
  const { health, tools, repos } = usePlatform();
  const [requested, setRequested] = useState(false);

  const checkStatus = () => {
    setRequested(true);
    health.reload();
    tools.reload();
    repos.reload();
  };

  return (
    <>
      <h1>Configuración</h1>
      <Card className="space-y-3">
        <h2>Estado de la plataforma</h2>
        <p className="text-text-600">
          Comprueba que el gateway y las herramientas respondan, y qué configuración falta.
        </p>
        <Button onClick={checkStatus}>Revisar estado</Button>
        {requested && <HealthBanner />}
      </Card>
      <Card className="space-y-3">
        <h2>Claude Code</h2>
        <p className="text-text-600">
          Cómo conectar Claude Code con Atalaya y qué herramientas y prompts expone.
        </p>
        <Link to="/claude" className={buttonClass('secondary')}>
          Conectar con Claude
        </Link>
      </Card>
    </>
  );
}
