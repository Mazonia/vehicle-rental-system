# Security Policy

## Reporting Security Issues

Please report security issues privately via email or repository security advisories. Do not open public issues for security vulnerabilities.

## What runs where

The public demo is a set of static files. It has no accounts, and everything a visitor enters stays in that visitor's browser.

`scan/serve.py` is a small server for your own computer or your own Wi-Fi. Changes need the desk code printed when it starts, wrong codes are counted, requests from other web pages are refused, and uploads are limited in size and number, checked and redrawn before use. It uses plain HTTP, and films are read by FFmpeg and COLMAP, so do not put it on the internet. [scan/README.md](scan/README.md) has the details.
