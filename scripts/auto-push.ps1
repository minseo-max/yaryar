# Claude가 응답을 마칠 때마다 실행: 변경이 있으면 커밋하고 GitHub로 푸시
$ErrorActionPreference = "Continue"
Set-Location -LiteralPath (git rev-parse --show-toplevel)
git add -A
git diff --cached --quiet
if ($LASTEXITCODE -ne 0) {
  git commit -m "auto: $(Get-Date -Format 'yyyy-MM-dd HH:mm')"
  git push
}
exit 0
