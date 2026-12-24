# 0002. LocalStack en Docker, Pulse en local

- Estado: aceptada
- Fecha: 2026-12-05

## Contexto

Para desarrollar Pulse hace falta una arquitectura en LocalStack que observar, reproducible y
que se levante con un comando. El desarrollo se hace en Windows.

## Decisión

- **LocalStack en Docker** con `docker-compose.yml` y una versión de imagen fijada.
- Al arrancar, un script de `infra/localstack/init/` crea una **arquitectura de ejemplo**:
  un tópico SNS que reparte a dos colas SQS; una de ellas tiene DLQ y la consume una Lambda
  que falla a propósito con los pedidos marcados (`pnpm demo:order fail`).
- **Pulse se ejecuta fuera de Docker** (`pnpm dev`) mientras se desarrolla.
- Más adelante, una **imagen Docker de Pulse** para distribuirlo. (Descartada: se distribuye como app de escritorio, ADR 0004.)

## Alternativas descartadas

- **Todo en Docker (Dev Containers):** en Windows, la recarga en caliente de Vite sobre
  volúmenes montados necesita sondeo de ficheros y es lenta, y `node_modules` entra en
  conflicto entre Windows y Linux.
- **Usar UrbanMove como entorno de desarrollo:** su topología aún no está cerrada y no debe
  depender de otro repositorio. UrbanMove queda como primer caso real.

## Consecuencias

- Las versiones recientes de LocalStack exigen un token de licencia (`LOCALSTACK_AUTH_TOKEN`),
  que cada desarrollador pone en su `.env`.
- El montaje de `/var/run/docker.sock` es necesario para que LocalStack ejecute Lambdas.
- La arquitectura de ejemplo sirve también para las pruebas de integración del descubrimiento.
