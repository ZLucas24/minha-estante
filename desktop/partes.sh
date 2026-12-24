#!/bin/bash
# Divide o instalador em partes de 20 MB, com um .bat que junta, confere e abre.
# Uso: desktop/partes.sh PASTA_DE_SAIDA
set -euo pipefail
exe="saida/Instalar Minha Estante.exe"; saida=$1
mkdir -p "$saida"; rm -f "$saida"/parte? "$saida/ABRIR-PARA-INSTALAR.bat"
split -b 20000000 -d -a 1 --numeric-suffixes=1 "$exe" "$saida/parte"
soma=$(sha256sum "$exe" | cut -d' ' -f1); lista=$(cd "$saida"; ls parte? | paste -sd+)
printf '%s\r\n' '@echo off' 'cd /d "%~dp0"' 'title Minha Estante' 'echo Preparando o instalador...' \
  "copy /y /b $lista \"Instalar Minha Estante.exe\" >nul" \
  "certutil -hashfile \"Instalar Minha Estante.exe\" SHA256 | findstr /i $soma >nul" 'if errorlevel 1 goto erro' \
  'start "" "Instalar Minha Estante.exe"' 'exit /b' ':erro' 'del "Instalar Minha Estante.exe" 2>nul' \
  'echo Alguma parte veio incompleta. Avise no projeto.' 'pause' > "$saida/ABRIR-PARA-INSTALAR.bat"
