# Research openings

The Research guide links to a filterable board built from the Pitt SCI research directory and the ADMT Lab FAQ. It preserves the source's descriptions of funding and deadlines and links to the original application instructions.

The daily [refresh workflow](https://github.com/pittcsc/pittcs-wiki/actions/workflows/research-openings.yml) writes a public snapshot to the dedicated `research-openings-data` branch. The board uses the bundled data until it can load a newer snapshot. If the Pitt SCI directory cannot be fetched or parsed, the last successful snapshot stays available. If the ADMT FAQ cannot be fetched or parsed, that run publishes the current SCI listings and omits the ADMT listing until it can be verified again.

Use **Run workflow** on the default branch for an immediate check. To run the parser locally:

```sh
python3 -m unittest discover -s scripts/research-openings -v
python3 scripts/research-openings/refresh.py --output /tmp/pitt-research-openings.json
```
