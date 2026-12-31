# Deployment

Trinetra has not been deployed yet. This guide puts a **demonstration** on a free Oracle Cloud server.
The setup script was tested in a Linux container with a local certificate, but not on Oracle Cloud itself.

```mermaid
flowchart LR
  V[Visitor] -- HTTPS --> C[Caddy<br/>free certificate]
  subgraph Server["One server, Docker Compose"]
    C --> T[Trinetra]
    T --> D[(data volume:<br/>database, models, pictures)]
    R[coturn<br/>relay for video calls]
  end
  V -. "video call, only when<br/>a direct one is blocked" .-> R
```

## What you need

- An [Oracle Cloud free account](https://www.oracle.com/cloud/free/). Sign-up checks a real credit card, or a debit card that
  works like one. It is not charged unless you upgrade ([Oracle's answer](https://www.oracle.com/lt/cloud/free/faq/)).
- The file [`deploy/server-setup.sh`](../deploy/server-setup.sh) on your computer.

The free allowance is 2 Arm processors and 12 GB of memory in total, in your home region only
([limits](https://docs.oracle.com/iaas/Content/FreeTier/resourceref.htm), checked in December 2026).

## Create the server

1. Open **Compute > Instances > Create instance** and name it `trinetra`.
2. **Change image**: choose Ubuntu 24.04.
3. **Change shape**: choose Ampere, `VM.Standard.A1.Flex`, with 2 OCPUs and 12 GB of memory.
4. **Advanced options > Management > Initialization script**: choose `server-setup.sh`.
5. **Networking**: create a new network with a public subnet, and tick **Automatically assign public IPv4 address**.
6. **SSH keys**: generate a key pair and save the private key. Never share it or commit it.
7. Create the server and note its public IP address.

If Oracle says it is out of capacity, try another availability domain or try again later.

## Open the ports

In the server's subnet, open the security list and add these ingress rules, all with source `0.0.0.0/0`.
Do this straight away, because the certificate check needs port 80 or 443.

| Protocol | Destination port | For |
| --- | --- | --- |
| TCP | `80` | Certificate, and sending visitors to HTTPS |
| TCP | `443` | The site |
| TCP | `3478` | Video call relay |
| UDP | `3478` | Video call relay |
| UDP | `49160-49199` | Video call relay |

## Open the site

After about 10 minutes the site answers at `https://<address>.sslip.io`, with dashes instead of dots in the address.
For example, 203.0.113.7 becomes `https://203-0-113-7.sslip.io`.

Sign in with `admin@trinetra.local`. To read its password:

```bash
ssh -i <private key file> ubuntu@<address> "sudo grep ADMIN_ /opt/trinetra/.env"
```

Then create an account for each staff member under **People and roles**.

## Video calls

Two browsers normally send picture and sound straight to each other. Many mobile networks block that, so the server also runs
[coturn](https://github.com/coturn/coturn), a free relay. The setup script writes `TRINETRA_TURN_HOST` (the public address of the server) and
`TRINETRA_TURN_SECRET` (random) into `.env`. The app gives each call its own relay password that expires, and the relay refuses private addresses.

A relayed call passes through the relay encrypted. A browser asks for up to two relay ports per call, just in case, so the 40 open ports are enough for about 10 calls at once.
The relay was tested with a real call in Docker, not yet on Oracle Cloud. If the server gets a new address, change `TRINETRA_TURN_HOST` and run the update command.

## Look after it

Run these on the server, in `/opt/trinetra`.

| Task | Command |
| --- | --- |
| Watch the setup | `sudo tail -f /var/log/cloud-init-output.log` |
| See the logs | `sudo docker compose --profile public logs -f` |
| Update to the latest version | `sudo git pull && sudo docker compose --profile public up -d --build` |
| Use your own domain | Point it at the server, change `SITE_ADDRESS` in `.env`, then run the update command |

Oracle may take back a free server that stays nearly idle for 7 days. A quiet demonstration can fall under that rule.
The site can be set up again with the same steps, and demonstration data is not meant to last.

## Demonstration mode

The script sets `TRINETRA_DEMO_MODE=true`. Every page then says that nobody answers requests, and reports, photos,
SOS requests, problem reports, family groups, alerts and pilgrim accounts are deleted after about a day. Use invented details and openly licensed photos.

For a real event, all of these are needed first:

- A team that watches the dashboards, and demonstration mode turned off.
- Legal advice on face recognition and location data, including India's Digital Personal Data Protection Act.
- Your own tile, search and routing servers. The public ones have fair-use limits.
- Backups and disk encryption.

## Other servers

The script works on any Ubuntu 24.04 server with a public address. To start only the app, without HTTPS, run `docker compose up -d --build`.

Behind another proxy, set `TRINETRA_SECURE_COOKIES=true` and let only that proxy reach the app. The app trusts the visitor
address the proxy sends, and uses it for rate limits.

## Memory

The image is about 700 MB, plus 410 MB for the models, which are downloaded on the first start.
Measured on Linux with a 12-second video, 2 processors and a hard memory limit:

| Memory limit | What works |
| --- | --- |
| 1 GB | Everything. All four footage checks together peaked at 913 MB |
| 512 MB | Pages, lost and found photos (269 MB) and, just barely, the weapon check. Crowd counting stops with an error message, and the rest of the site keeps running |

Allow 2 GB for long videos or several cameras.
