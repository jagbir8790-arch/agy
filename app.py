import time
import logging
import xml.etree.ElementTree as ET
import requests
from flask import Flask, jsonify, render_template, request

# Setup logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = Flask(__name__)

# Feed URL
FEED_URL = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"

# In-memory cache
cache = {
    "data": None,
    "last_fetched": 0,
    "ttl": 300  # 5 minutes cache TTL
}

def parse_release_notes(xml_content):
    """
    Parses the BigQuery Atom feed XML content and returns a list of dictionaries.
    """
    try:
        root = ET.fromstring(xml_content)
        # Atom feed namespace
        ns = {'atom': 'http://www.w3.org/2005/Atom'}
        
        entries = []
        for entry in root.findall('atom:entry', ns):
            title_node = entry.find('atom:title', ns)
            title = title_node.text if title_node is not None else "Release Note"
            
            updated_node = entry.find('atom:updated', ns)
            updated = updated_node.text if updated_node is not None else ""
            
            id_node = entry.find('atom:id', ns)
            entry_id = id_node.text if id_node is not None else ""
            
            # Find alternate link if present, or first link
            link_href = ""
            link_nodes = entry.findall('atom:link', ns)
            for link in link_nodes:
                rel = link.attrib.get('rel', '')
                if rel == 'alternate' or not link_href:
                    link_href = link.attrib.get('href', '')
            
            content_node = entry.find('atom:content', ns)
            content = content_node.text if content_node is not None else ""
            
            entries.append({
                "title": title.strip(),
                "updated": updated.strip(),
                "id": entry_id.strip(),
                "link": link_href.strip(),
                "content": content.strip()
            })
            
        return entries
    except Exception as e:
        logger.error(f"Error parsing XML feed: {e}")
        raise e

def fetch_feed(force=False):
    """
    Fetches the Atom feed from BigQuery. Uses in-memory cache if TTL has not expired.
    """
    now = time.time()
    if not force and cache["data"] is not None and (now - cache["last_fetched"] < cache["ttl"]):
        logger.info("Serving from cache")
        return cache["data"], False
    
    logger.info("Fetching fresh data from BigQuery feed")
    try:
        response = requests.get(FEED_URL, timeout=15)
        response.raise_for_status()
        
        # Parse xml
        entries = parse_release_notes(response.content)
        
        # Update cache
        cache["data"] = entries
        cache["last_fetched"] = now
        return entries, True
    except Exception as e:
        logger.error(f"Failed to fetch or parse release notes: {e}")
        # Return cache if available even if expired, otherwise re-raise
        if cache["data"] is not None:
            logger.info("Returning stale cache due to fetch failure")
            return cache["data"], False
        raise e

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/release-notes')
def get_release_notes():
    force_refresh = request.args.get('refresh', 'false').lower() == 'true'
    try:
        entries, is_fresh = fetch_feed(force=force_refresh)
        return jsonify({
            "success": True,
            "data": entries,
            "is_fresh": is_fresh,
            "last_fetched": cache["last_fetched"]
        })
    except Exception as e:
        return jsonify({
            "success": False,
            "error": str(e)
        }), 500

if __name__ == '__main__':
    app.run(debug=True, host='127.0.0.1', port=5000)
