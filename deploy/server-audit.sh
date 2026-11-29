#!/usr/bin/env bash
# Read-only. No package installation, restart, firewall or certificate changes.
set -u
uname -a
cat /etc/os-release
getconf _NPROCESSORS_ONLN
free -h
swapon --show
df -h
node --version
npm --version
command -v node
pm2 list
nginx -v
sudo -n nginx -t
sudo -n ufw status verbose
ss -lntp
systemctl --no-pager --type=service --state=running
sudo -n certbot certificates
# Never print environment files, process environments, private keys or nginx -T
# (existing inline proxy credentials could appear there).
