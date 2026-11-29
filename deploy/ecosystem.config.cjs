module.exports = { apps: [{
    name: 'knozo', script: 'Server.js', cwd: '/srv/knozo/current',
    instances: 1, exec_mode: 'fork', autorestart: true,
    restart_delay: 5000, kill_timeout: 35000,
    env: { NODE_ENV: 'production', DOTENV_CONFIG_PATH: '/etc/knozo/knozo.env' }
}] };
