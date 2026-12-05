@echo off
rem Monk native messaging host. Chrome/Edge start this for the Monk shield extension.
rem NOT REGISTERED YET. Registering = a registry key under NativeMessagingHosts (needs Tim's yes).
node "%~dp0..\native-host.mjs" %*
