# SonarQube local (Hospital Yellow)

Pila independiente: `his-sonarqube` (<= 2,3 GB) + `his-sonarqube-db` (<= 256 MB). Dashboard: http://localhost:9000

```bash
cd hospital-b/sonarqube
docker compose -f docker-compose.sonar.yml up -d      # levantar (1er arranque: 2-4 min; esperar /api/system/status = UP)
docker compose -f docker-compose.sonar.yml stop       # parar conservando datos (volumenes)
docker compose -f docker-compose.sonar.yml down -v    # borrar TODO (incluye historial)

# analizar (token: Mi cuenta > Seguridad > Generar token)
export SONAR_TOKEN=...
(cd .. && npx jest --coverage --coverageReporters=lcov --coverageDirectory=sonarqube/.cov-b)   # opcional
COV_B=$PWD/.cov-b/lcov.info ./analyze.sh hospital-b     # o: hospital-web | all
```

Proyectos: `hospital-b` y `hospital-web` (propiedades en `hospital-b/sonar-project.properties` y `hospital-web/sonar-project.properties`).
Detalle completo: `hospital-b/docs/sonarqube.md`.
